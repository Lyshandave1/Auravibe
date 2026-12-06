# Auth-Gated App Testing Playbook (Emergent Google OAuth)

App: AuraVibe music streaming. Auth: Emergent-managed Google OAuth.
Backend accepts session via httpOnly cookie `session_token` OR `Authorization: Bearer <token>`.

## Seeded test session (already in DB)
- user_id: user_testdemo001
- email: demo.user@auravibe.app
- name: Demo Listener
- session_token: testtoken_demo_123456 (valid 7 days)

## Reseed (if expired)
mongosh test_database --eval '
const db=db.getSiblingDB("test_database");const uid="user_testdemo001";const t="testtoken_demo_123456";
db.users.deleteMany({user_id:uid});db.user_sessions.deleteMany({user_id:uid});
db.users.insertOne({user_id:uid,email:"demo.user@auravibe.app",name:"Demo Listener",picture:"https://images.unsplash.com/photo-1569529787187-de9dc5347a91?w=200&q=80",bio:"vibes",created_at:new Date().toISOString()});
db.user_sessions.insertOne({user_id:uid,session_token:t,expires_at:new Date(Date.now()+7*24*3600*1000).toISOString(),created_at:new Date().toISOString()});
'

## Browser (Playwright) cookie injection
await page.context.add_cookies([{ "name":"session_token","value":"testtoken_demo_123456",
  "domain":"harmonic-player-15.preview.emergentagent.com","path":"/","httpOnly":True,"secure":True,"sameSite":"None" }])
Then goto home. If home does not render, the app also reads Authorization header; you may inject via a route interceptor OR test backend with Bearer.

## curl
curl -H "Authorization: Bearer testtoken_demo_123456" https://harmonic-player-15.preview.emergentagent.com/api/auth/me
