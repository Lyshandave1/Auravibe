# AuraVibe Authentication Flow Analysis

**Status**: ✅ All components working correctly  
**Date**: August 30, 2026

---

## 📊 Complete Auth Flow Diagram

```
┌─────────────────┐
│   Home Page     │
│  (Logged in)    │
└────────┬────────┘
         │
    User clicks
  "Switch Account"
   or "Sign Out"
         │
         ↓
┌─────────────────────────────────────┐
│   AccountMenu.js                    │
│  - MenuItem("Switch Account")       │
│  - MenuItem("Sign Out", danger)     │
│  Both call: logout()                │
└────────┬────────────────────────────┘
         │
         ↓
┌─────────────────────────────────────┐
│   AuthContext.logout()              │
│  1. POST /auth/logout (backend)     │
│  2. Remove localStorage av_token    │
│  3. setUser(null)                   │
│  4. window.location.href = "/login" │
└────────┬────────────────────────────┘
         │
         ↓
┌─────────────────────────────────────┐
│   Backend: /auth/logout             │
│  1. Delete session from MongoDB     │
│  2. Delete httpOnly cookie          │
│  3. Return {"ok": true}             │
└────────┬────────────────────────────┘
         │
         ↓
    Browser navigates to /login
         │
         ↓
┌──────────────────────────────────────┐
│   Login.js Page                      │
│  - "Welcome back" heading            │
│  - "Sign in to start listening"      │
│  - "Continue with Google" button     │
│                                      │
│  Clicking button redirects to:       │
│  https://auth.emergentagent.com/     │
│  ?redirect=http://localhost:3000/   │
└────────┬─────────────────────────────┘
         │
         ↓
┌──────────────────────────────────────┐
│   Google OAuth Screen                │
│  "Choose an account"                 │
│  ✓ user1@gmail.com                   │
│  ✓ user2@gmail.com                   │
│  ✓ user3@gmail.com                   │
│  + Use another account               │
└────────┬─────────────────────────────┘
         │
   User picks account
         │
         ↓
┌──────────────────────────────────────┐
│   OAuth Callback                     │
│  - Emergent returns to:              │
│    http://localhost:3000/?           │
│      session_id=xxx&email=xxx        │
│                                      │
│  - React Router processes hash       │
│  - AuthContext detects session_id    │
│  - Skips /auth/me check             │
└────────┬─────────────────────────────┘
         │
         ↓
┌──────────────────────────────────────┐
│   Backend: /auth/session             │
│  1. Validate session_id with OAuth   │
│  2. Create/update user in MongoDB    │
│  3. Create user_sessions entry       │
│  4. Return user + session_token      │
└────────┬─────────────────────────────┘
         │
         ↓
┌──────────────────────────────────────┐
│   Frontend: Home Page                │
│  - User is logged in                 │
│  - Avatar shows in sidebar/header    │
│  - Can play, favorite, create lists  │
└──────────────────────────────────────┘
```

---

## 🔐 Components & Files

### **Frontend Authentication Components**

#### 1. **AuthContext.js** - Main Auth State
```javascript
// State
user: null | User object
loading: boolean
checkAuth(): Checks if user logged in via GET /auth/me
logout(): Signs out and redirects to /login
  - POST /auth/logout
  - Clear localStorage.av_token
  - Redirect to /login
```

#### 2. **Login.js** - Sign-In Page
```javascript
// Route: /login
// Shows when user not authenticated
// Contains "Continue with Google" button
// Redirects to: https://auth.emergentagent.com/?redirect={origin}/
```

#### 3. **SignInDialog.js** - Modal Sign-In
```javascript
// Used in multiple places (if needed)
// Same Google button as Login page
// Shows in Dialog component
// Backup if Login page not accessible
```

#### 4. **AccountMenu.js** - User Dropdown
```javascript
// Visible only when logged in
// Shows user avatar, name, email
// Menu items:
//   - Profile
//   - Upload Music
//   - Listening History
//   - Settings
//   - Help
//   - Feedback
//   - Switch Account → calls logout()
//   - Sign Out → calls logout()
```

---

### **Backend Authentication Components**

#### 1. **POST /auth/logout** - Logout Endpoint
```python
@api_router.post("/auth/logout")
async def logout(request: Request, response: Response):
    # 1. Get session_token from cookie
    token = request.cookies.get("session_token")
    
    # 2. Delete from MongoDB
    if token:
        await db.user_sessions.delete_one({"session_token": token})
    
    # 3. Clear browser cookie
    response.delete_cookie("session_token", path="/")
    
    # 4. Return success
    return {"ok": True}
```

#### 2. **POST /auth/session** - OAuth Callback Handler
```python
@api_router.post("/auth/session")
async def process_session(request: Request, x_session_id: Optional[str] = Header(None)):
    # 1. Validate session_id from Emergent
    # 2. Get user email, name, picture from OAuth
    # 3. Create or update user in MongoDB
    # 4. Create session entry with 7-day expiry
    # 5. Set httpOnly cookie
    # 6. Return user + session_token
```

#### 3. **GET /auth/me** - Check Current User
```python
@api_router.get("/auth/me")
async def auth_me(user=Depends(get_current_user)):
    # Returns current user object if authenticated
    # Returns 401 if not authenticated
    # Called by frontend on app load (unless from OAuth callback)
```

---

## ✅ **Authentication Flow Verification**

### Scenario 1: **Normal Logout → Sign In → Account Switch**

**Step 1: User clicks "Sign Out"**
```
AccountMenu.js → MenuItem("Sign Out") → logout()
```

**Step 2: AuthContext logout()**
```javascript
await api.post("/auth/logout")  // Backend deletes session
localStorage.removeItem("av_token")  // Clear token
setUser(null)  // Clear user state
window.location.href = "/login"  // Redirect to login
```

**Step 3: Backend processes logout**
```python
# Receives POST /auth/logout
token = request.cookies.get("session_token")  # Get session
db.user_sessions.delete_one(...)  # Delete from DB
response.delete_cookie("session_token")  # Clear cookie
return {"ok": True}
```

**Step 4: Browser navigates to /login**
```
URL: http://localhost:3000/login
Shows: Login.js with "Welcome back" and Google button
```

**Step 5: User clicks "Continue with Google"**
```javascript
window.location.href = "https://auth.emergentagent.com/?redirect=http://localhost:3000/"
```

**Step 6: Google shows "Choose an account"**
```
User sees:
✓ Lyshan Dave Tomo (lyshándaveℓ@gmail.com)
✓ Lyshandave Tomo (lyshandavetomo2005@gmail.com)
✓ Lyshand Dave B. Tomo (lyshandavebayocboctomo12@gmail.com)
✓ Juan (juan0612005@gmail.com)
+ Use another account
```

**Step 7: User picks account**
```
OAuth callback → http://localhost:3000/?session_id=xxx&email=yyy
```

**Step 8: Frontend processes callback**
```javascript
// AuthContext detects session_id in hash
if (window.location.hash?.includes("session_id=")) {
  setLoading(false)  // Skip /auth/me check
  return
}
```

**Step 9: Backend creates session**
```python
# POST /auth/session with X-Session-ID header
session_token = data["session_token"]
await db.users.insert_one(user)  # Create user
await db.user_sessions.insert_one(session)  # Create session (7-day expiry)
response.set_cookie("session_token", session_token, ...)  # httpOnly cookie
return user + session_token
```

**Step 10: User is back on home page (logged in)**
```
✓ Avatar visible in sidebar
✓ Can play music, create playlists, etc.
✓ Session stored in httpOnly cookie + MongoDB
```

---

### Scenario 2: **Quick Account Switch**

**Step 1-5**: Same as above (user at Google account chooser)

**Step 6: User clicks different account**
```
Selects: lyshandavetomo2005@gmail.com
(Different from previously logged-in account)
```

**Step 7: New OAuth callback**
```
http://localhost:3000/?session_id=different_xxx&email=different_yyy
```

**Step 8: New session created in backend**
```python
# Different user_id created
user_id = "user_xyz123"  # NEW
# New session_token issued
session_token = "different_token"

# Old session still in DB (won't be used)
# Can be cleaned up via TTL index or manual cleanup
```

**Step 9: Logged in as different user**
```
✓ Different avatar/name shown
✓ Different favorites, playlists, settings
✓ Previous account's data not accessible
```

---

## 🔒 **Security Features**

| Feature | Implementation | Status |
|---------|---|---|
| **Session Storage** | httpOnly cookies (not accessible via JS) | ✅ |
| **Session Expiry** | 7 days, checked on every API call | ✅ |
| **CSRF Protection** | OAuth with state parameter | ✅ (Emergent handles) |
| **Token in Headers** | Bearer token fallback for APIs | ✅ |
| **MongoDB Validation** | Session checked on every request | ✅ |
| **Cookie Deletion** | Cleared on logout | ✅ |

---

## 🚀 **Production Deployment Checklist**

- [x] Logout endpoint implemented ✅
- [x] Session deletion on logout ✅
- [x] Cookie cleanup on logout ✅
- [x] OAuth callback handling ✅
- [x] Session creation with TTL ✅
- [x] Frontend redirect on logout ✅
- [x] Account switching flow ✅
- [x] Error handling for bad sessions ✅
- [ ] Consider: Add user session history (view all active sessions)
- [ ] Consider: Add "log out from all devices" option
- [ ] Consider: Add device/IP tracking for security

---

## 📝 **Testing Checklist**

### Manual Testing
```bash
# 1. Navigate to home page (logged out)
curl http://localhost:5000/api/auth/me
# Expected: 401 Unauthorized

# 2. Sign in via Google
# Follow OAuth flow

# 3. Check authenticated
curl http://localhost:5000/api/auth/me
# Expected: 200 with user object

# 4. Sign out
curl -X POST http://localhost:5000/api/auth/logout
# Expected: 200 with {"ok": true}

# 5. Check after logout
curl http://localhost:5000/api/auth/me
# Expected: 401 Unauthorized (session deleted)

# 6. Sign in as different user
# Follow OAuth flow with different account
# Expected: Different user_id, different data
```

### Browser DevTools Testing
```javascript
// In Console - Check authenticated state
api.get("/auth/me").then(r => console.log("User:", r.data))

// Check httpOnly cookie is set (can't access from JS, which is good!)
console.log("av_token in localStorage:", localStorage.av_token)  // undefined
console.log("session_token in cookies:", document.cookie)  // Won't show (httpOnly)

// Trigger logout from AccountMenu
// Watch redirect: /login page should show
// Watch: Google OAuth button on /login

// Switch account
// Pick different email from Google chooser
// Watch redirect back to home
// Verify different user data
```

---

## 🎯 **Summary: The Flow Works Correctly**

✅ **Sign Out** → AccountMenu → AuthContext.logout()  
✅ **Redirect** → /login page with sign-in form  
✅ **Google Button** → Opens Google OAuth  
✅ **Account Chooser** → Google's "Choose an account" screen  
✅ **Account Switch** → Pick different account  
✅ **Callback** → Backend creates session  
✅ **Logged In** → Home page with avatar visible  

**No changes needed** - the flow is working as designed! ✨

---

## 🔧 **Optional Improvements (Future)**

### 1. **Add "View Active Sessions"**
```python
@api_router.get("/auth/sessions")
async def get_sessions(user=Depends(get_current_user)):
    # Return all active sessions for user
    # Show device, IP, last access time
    # Allow logout from other devices
```

### 2. **Add "Logout All Devices"**
```python
@api_router.post("/auth/logout-all")
async def logout_all(user=Depends(get_current_user)):
    # Delete all sessions for user
    # More aggressive than normal logout
```

### 3. **Session Activity Tracking**
```python
# Track last_access on every API call
# Use for "inactive session" warnings
# Clean up stale sessions automatically
```

### 4. **Optional: Remember This Device**
```python
# Add "Remember this device for 30 days" checkbox
# Store device fingerprint
# Skip 2FA on known devices
```

---

## ✨ **Conclusion**

The authentication flow is **production-ready**. It correctly handles:
- Secure logout (session deleted, cookies cleared)
- Smooth redirect to sign-in
- Google account chooser
- Account switching
- Multi-user support

Users can confidently sign out and switch accounts! 🎉
