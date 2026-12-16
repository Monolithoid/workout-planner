# Connect IQ SDK on WSL2 (Ubuntu)

How to install the Garmin Connect IQ SDK in WSL2 and run the watch app in the simulator
(Venu 3). Verified on Windows 11 + WSLg, Ubuntu 26.04, SDK 9.3.1, OpenJDK 25, simulator 5.2.0
(the SDK Manager started without any workaround there).

> The SDK Manager and the simulator are GUI programs. They need **WSLg** (Windows 11, or
> Windows 10 22H2 with a recent WSL). Check with `echo $WAYLAND_DISPLAY $DISPLAY`: both
> should be non-empty.

## 1. Prerequisites

```bash
sudo apt update
sudo apt install -y default-jre unzip curl \
  libusb-1.0-0 libkrb5-3 libjpeg-turbo8 libsoup-3.0-0 libwebkit2gtk-4.1-0 libgtk-3-0
java -version   # a JRE is required by the compiler (monkeyc)
```

Package names vary by Ubuntu release; if one is not found, search with `apt search <name>`.

## 2. Get the SDK Manager

1. Create a Garmin developer account and download the **Linux SDK Manager** from
   <https://developer.garmin.com/connect-iq/sdk/>.
2. Extract it (e.g. in `~/garmin/sdk-manager`).

**Possible problem on Ubuntu 24.04:** the official SDK Manager may link against `libwebkit2gtk-4.0`,
which that release no longer ships (it only has 4.1). It worked directly on Ubuntu 26.04,
so try it first. If it fails with
`libwebkit2gtk-4.0.so.37: cannot open shared object file`, either:

- use the community repackaging
  [pcolby/connectiq-sdk-manager](https://github.com/pcolby/connectiq-sdk-manager) (unofficial,
  loads the 4.1 library), or
- install the 4.0 packages from an older Ubuntu archive (fragile, pins old libraries).

## 3. Install the SDK and the Venu 3 device

1. Run the SDK Manager (`./sdkmanager` from its `bin/` folder), sign in.
2. Download the latest **SDK** and set it as current.
3. In the *Devices* tab, download **Venu 3** (and Venu 3S if wanted).

Files land in `~/.Garmin/ConnectIQ/`. Add the SDK tools to your `PATH`
(adjust the version folder):

```bash
echo 'export PATH="$(ls -d $HOME/.Garmin/ConnectIQ/Sdks/*/ | sort | tail -1)bin:$PATH"' >> ~/.bashrc
source ~/.bashrc
monkeyc --version
```

## 4. Developer key

Apps must be signed. Generate a key **outside the repository** (never commit it; `*.der` is
git-ignored anyway):

```bash
mkdir -p ~/.garmin-keys
openssl genrsa -out ~/.garmin-keys/key.pem 4096
openssl pkcs8 -topk8 -inform PEM -outform DER -in ~/.garmin-keys/key.pem \
  -out ~/.garmin-keys/developer_key.der -nocrypt
```

## 5. Build and run in the simulator

From the app folder (`watch-app/`, once the app exists):

```bash
connectiq &                      # starts the simulator window (via WSLg)
monkeyc -d venu3 -f monkey.jungle -o bin/app.prg -y ~/.garmin-keys/developer_key.der
monkeydo bin/app.prg venu3       # runs it in the simulator
```

The simulator reaches the server over HTTP(S). Point the app at a server that is reachable
from WSL2: `localhost` works for a server running inside WSL2. Do not commit server
addresses; keep them in a local, git-ignored settings file.

## 6. VS Code (optional)

Install the **Monkey C** extension in VS Code with the *WSL* extension, open the folder from
WSL, then run the command *Monkey C: Set Developer Key* and *Monkey C: Run*.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| No window appears | WSLg missing: `wsl --update` from Windows PowerShell, then `wsl --shutdown`. |
| `libwebkit2gtk-4.0.so.37` not found | See section 2. |
| `java: command not found` | `sudo apt install default-jre`. |
| Simulator crashes at start | Try `LIBGL_ALWAYS_SOFTWARE=1 connectiq`. |
| Real watch over USB | Not supported in WSL2 without `usbipd`; test on the simulator, then sideload the `.prg` from Windows. |
