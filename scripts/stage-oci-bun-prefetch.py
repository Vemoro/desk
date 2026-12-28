"""Stage one native WebKit output in a fresh Bun prefetch cache for relinking."""

import argparse
import hashlib
import io
import json
from pathlib import Path
import tarfile

REVISION = 'd6375c72affe0f70222cdcb45012b10f0bf3a9d5'
VARIANT = 'bun-webkit-linux-amd64-musl-lto'
URL = f'https://github.com/oven-sh/WebKit/releases/download/autobuild-{REVISION}/{VARIANT}.tar.gz'
KEY = hashlib.sha256(URL.encode()).hexdigest()[:32]
BUNDLE = 'bun-webkit'
JSC_LIBRARY = 'lib/libJavaScriptCore.a'
CONFIG = 'include/cmakeconfig.h'
ORIGINAL_JSC = '57aa44ff1bcc794be0901b06468b2b136511a3ca9ae3ff0aad144839f1351f08'
LIBRARIES = {'JavaScriptCore', 'WTF', 'bmalloc', 'icudata', 'icui18n', 'icuio', 'icutu', 'icuuc'}
LIBRARY_PATHS = {f'lib/lib{name}.a' for name in LIBRARIES}


def sha256(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def add_bytes(archive, name, data):
    item = tarfile.TarInfo(f'{BUNDLE}/{name}')
    item.size = len(data)
    archive.addfile(item, io.BytesIO(data))


def static_output(directory):
    files = sorted(directory.rglob('*'))
    if any(path.is_symlink() or not (path.is_dir() or path.is_file()) for path in files):
        raise ValueError('The upstream artifact must contain regular files and directories only.')
    return {path.relative_to(directory).as_posix(): path for path in files if path.is_file()}


def stage(directory, cache):
    if cache.resolve().is_relative_to(directory.resolve()):
        raise ValueError('The prefetch cache must be outside the native build output.')
    files = static_output(directory)
    if {name for name in files if name.startswith('lib/') and name.endswith('.a')} != LIBRARY_PATHS:
        raise ValueError('The native artifact must contain the eight expected static libraries.')
    if CONFIG not in files or 'bin/jsc' not in files:
        raise ValueError('The native archive is incomplete.')
    for name in LIBRARY_PATHS:
        with files[name].open('rb') as library:
            if library.read(8) != b'!<arch>\n':
                raise ValueError(f'Expected a standalone static archive: {name}')
    with files['bin/jsc'].open('rb') as shell:
        header_bytes = shell.read(64)
    if header_bytes[:6] != b'\x7fELF\x02\x01' or header_bytes[18:20] != b'\x3e\x00':
        raise ValueError('The JavaScriptCore shell must be a Linux x86-64 ELF executable.')

    replacement_digest = sha256(files[JSC_LIBRARY])
    if replacement_digest == ORIGINAL_JSC:
        raise ValueError('The JavaScriptCore library still matches the published original.')
    header = files[CONFIG].read_bytes()
    stamp = f'#define BUN_WEBKIT_VERSION "{REVISION}"'.encode()
    markers = [line for line in header.splitlines() if b'BUN_WEBKIT_VERSION' in line]
    if markers and markers != [stamp]:
        raise ValueError('The generated header contains an unexpected WebKit revision.')
    if not markers:
        header = header.rstrip(b'\n') + b'\n' + stamp + b'\n'

    package = {'name': VARIANT, 'version': f'0.0.1-{REVISION}', 'os': ['linux'], 'cpu': ['x64'],
               'repository': 'https://github.com/oven-sh/WebKit'}
    cache.mkdir()
    by_url = cache / 'by-url'
    by_url.mkdir()
    output = by_url / KEY
    try:
        with tarfile.open(output, 'x:gz') as archive:
            for name, path in files.items():
                if name in {CONFIG, 'package.json'} or (name.startswith('lib/') and '.so' in path.suffixes):
                    continue
                archive.add(path, f'{BUNDLE}/{name}', recursive=False)
            add_bytes(archive, CONFIG, header)
            add_bytes(archive, 'package.json', json.dumps(package).encode() + b'\n')
    except Exception:
        output.unlink(missing_ok=True)
        raise
    return {'prefetch_key': KEY, 'archive_sha256': sha256(output), 'jsc_sha256': replacement_digest,
            'webkit_revision': REVISION, 'native_link_executed': False}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('native_webkit_output', type=Path)
    parser.add_argument('new_prefetch_cache', type=Path)
    args = parser.parse_args()
    print(json.dumps(stage(args.native_webkit_output, args.new_prefetch_cache), indent=2))
