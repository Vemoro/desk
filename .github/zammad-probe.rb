# Bootstrap exclusively for the empty, ephemeral Zammad database in the probe.
UserInfo.current_user_id = 1
Setting.set('api_token_access', true)
Setting.set('system_init_done', true)
group = Group.find_by!(name: 'Users')
agent = User.create!(
  firstname: 'Desk', lastname: 'Prüfagent', email: 'agent@example.test',
  login: 'agent@example.test', password: SecureRandom.hex(28),
  roles: [Role.find_by!(name: 'Agent')], active: true, created_by_id: 1, updated_by_id: 1
)
UserGroup.create!(group: group, user: agent, access: 'full')
customer = User.create!(
  firstname: 'Mara', lastname: 'Muster', email: 'mara@example.test',
  login: 'mara@example.test', roles: [Role.find_by!(name: 'Customer')],
  active: true, created_by_id: 1, updated_by_id: 1
)
channel = Channel.create!(
  area: 'Email::Account', group: group, active: true, created_by_id: 1, updated_by_id: 1,
  options: {
    inbound: { adapter: 'null', options: {} },
    outbound: { adapter: 'smtp', options: { host: 'capture', port: 1025, enable_starttls_auto: false } }
  }
)
sender = EmailAddress.create!(
  channel: channel, name: 'Muster Auftragsservice', email: 'service@example.test',
  active: true, created_by_id: 1, updated_by_id: 1
)
group.update!(email_address: sender)
token = Token.create!(
  action: 'api', name: 'Desk release probe', persistent: true, user: agent,
  preferences: { permission: ['ticket.agent'] }
)
puts "DESK_PROBE #{token.token} #{group.id} #{customer.id}"
