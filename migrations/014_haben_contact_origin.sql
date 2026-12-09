ALTER TABLE contacts ADD COLUMN haben_origin text;
ALTER TABLE contacts ADD CONSTRAINT contacts_haben_origin_requires_association
  CHECK (haben_origin IS NULL OR haben_id IS NOT NULL OR haben_export_pending);
