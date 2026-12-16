# Garmin watch app (Connect IQ)

Reserved for the Connect IQ app (Monkey C) for the Garmin Venu 3. **Not part of the first
release**: the site, the server and the in-browser watch simulator come first.

The app will talk to the server through the HTTP/JSON protocol described in
`docs/protocole-montre.md`; nothing in the site or server should need to change to plug it in.

Setup on WSL2: see `docs/connect-iq-wsl2.md`.

Never commit developer keys (`*.der`, `*.pem`): they are git-ignored.
