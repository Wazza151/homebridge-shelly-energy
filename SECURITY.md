# Security

## Reporting a problem

Please report security problems privately, through this repository's **Security → Report a vulnerability** page, not in a
public issue. Say what you found, how to see it, and which version you were on.

## How the plugin protects your home

- **Your readings never leave your home network.** No accounts, cloud services or analytics. Shelly and Matter addresses must be on the
  home network; anything else is refused. Find Shellys asks only the Homebridge computer's own network, and only when pressed.
- **Read-only to your devices.** It never switches a Shelly or Matter device; Apple Home tiles only show.
- **The meter's stored records** (to fill gaps and show past days) are read from the meter on your home network, and only read.
- **Your data is this account's only.** Its folder (`home-energy` in Homebridge's storage) and everything in it, including the
  Matter controller's credentials, backups and recordings, can be opened only by the account Homebridge runs as.
- **The settings page** reaches the plugin through a socket file only that account can open, with a random key: no network port.
- **The optional web page** (off until a PIN is set) answers home-network addresses and names only, and only requests from its
  own page. The PIN (6 to 32 characters) is kept as a scrypt hash; a signed-in browser holds a random key in an HttpOnly,
  Secure, SameSite=Strict cookie for 30 days. Five wrong PINs make that address wait 10 minutes, and 30 from the whole network pause
  sign-in for everyone. It can never change its own PIN or settings.
- **HTTPS only.** The plugin makes its own certificate (kept in `home-energy/web-tls.json`, never in the plugin's own
  backups). A browser asks
  once whether to trust it; compare the SHA-256 fingerprint shown on the settings page. A plain `http://` request is only sent
  on to `https://`, and nothing is served or accepted unencrypted.
- **View only to start with.** A signed-in browser can change nothing until changes are allowed on the settings page. After
  updating from a version whose web page used plain HTTP, the PIN is kept, the page is view-only and browsers sign in again.
- **Backups.** The plugin's own backups leave out the web page's PIN, its certificate and the Electricity Maps key. A full
  Homebridge backup copies the whole `home-energy` folder, so it holds all of them and the Matter controller's credentials:
  keep those backups private.
- **The weather (off unless switched on).** Goes outside the home network: the town name you look up,
  and then its position rounded to 0.1 degree, to Open-Meteo over HTTPS. No account or key, and nothing about your energy use.
- **Clean power (off unless switched on).** Goes outside the home network: your region and your own key, to Electricity Maps
  over HTTPS. Nothing about your energy use.

## Packages

The plugin uses matter.js and the Homebridge UI helper. Every change is built and linted on each supported Node version and
checked by CodeQL, and Dependabot opens a pull request when a package has an update or a fix.
