---
'@sedge-hq/sedge': patch
---

Signing in to a provider sedge has no client ID for (X, say) no longer ends with "the user
cancelled" when you have none yet: sedge says what to register with the provider and the redirect
address to give it, and asks for the client ID again on the next sign-in. A sign-in that didn't
happen shows as not done, rather than "✓ Done".
