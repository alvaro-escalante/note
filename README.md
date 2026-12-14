<h1 align="center">
  <img src="apps/web/public/icon-192.png" width="64" align="absmiddle" alt="">
  Note
</h1>

<p align="center">
  Your own notes app, on your own server.<br>
  Works offline on every device and syncs in the background.
</p>

---

## What you get

- **A notes app** with folders, tags, checklists, tables, images and real code blocks with syntax highlighting.
- **Files and images right in your notes.** Paste or drop in photos, PDFs or any other file, up to 500 MB each. Images show inline and as thumbnails in the note list, PDFs open in place, and the Attachments view lists every file you have kept. Files added offline upload by themselves when you are back online.
- **Apps for Mac, Android, iPhone and any browser.** Every device keeps its own copy, so it opens instantly and works without internet.
- **Your notes stay with you.** Everything is stored on a server you control. One account, just for you.
- **English and Spanish**, following your system language.

![Note on a Mac: folders and tags in the sidebar, notes with image thumbnails, and an open note with an image, a checklist, a table and a syntax-highlighted code block](docs/readme/hero.png)

## How it works

![How Note works: browser, Mac, Android and iPhone apps sync over HTTPS with your server, which runs the Note container, a Postgres database and an attachments folder](docs/readme/how-it-works.svg)

You run **one small server** (two Docker containers: Note and its database).
Your apps talk to it over HTTPS. If the server is down or you're offline,
you keep writing; changes sync when it's back.

---

## Install the server (about 10 minutes)

The easiest way is **[Coolify](https://coolify.io)**, a free control panel
for your server that handles HTTPS, updates and backups from a web page.
Already have a server with Docker and don't want Coolify? Skip to
[Without Coolify](#without-coolify).

![Four steps: paste the file into Coolify, pick an email and password, add a domain and deploy, then sign in](docs/readme/steps.svg)

### What you need

|                             |                                                                                               |
| --------------------------- | --------------------------------------------------------------------------------------------- |
| **A server**                | Any Linux VPS or home server with 1 GB RAM. A free Oracle Cloud ARM machine is plenty.        |
| **Coolify** installed on it | One command, see [Coolify's install guide](https://coolify.io/docs/get-started/installation). |
| **A domain name**           | Something like `notes.example.com`, pointing at your server.                                  |

### Step 1: Create the app in Coolify

1. Open Coolify and go to **Projects > New Resource**.
2. Choose **Docker Compose Empty**.
3. Copy everything in [`docker-compose.selfhost.yml`](docker-compose.selfhost.yml) and paste it in.

### Step 2: Choose your account

Open the **Environment Variables** tab and fill in two values:

| Variable         | What to put                                |
| ---------------- | ------------------------------------------ |
| `ADMIN_EMAIL`    | The email you'll sign in with              |
| `ADMIN_PASSWORD` | A password with **at least 12 characters** |

That's all. Coolify creates the database password and the secret key on its own.

> These two values are only used the **first time** the server starts, to create
> your account. Changing them later does nothing.

### Step 3: Add your domain and deploy

1. Click the **note** service and set its **Domain** to `https://notes.example.com` (your own).
2. Click **Deploy**. The first start takes a minute or two.
3. When the status turns green, open your domain in a browser. You should see the sign-in screen.

---

## Install the apps

The apps start with no server. The first time, they ask for yours.

### Browser (any computer)

Open your domain and sign in. To install it like an app, use your browser's
**Install** option (in Chrome and Edge it's in the address bar).

### Mac

1. Download `Note-<version>-universal.dmg` from the [latest release](../../releases/latest).
2. Open it and drag **Note** to **Applications**.
3. Open Note. If macOS says it "can't be opened" (it isn't from the App
   Store), open **System Settings > Privacy & Security**, scroll down and click
   **Open Anyway** next to Note. You only do this once.
4. Enter your server and sign in:

![On the Mac sign-in screen, type your server address under "Choose your notes server", click Save, then sign in](docs/readme/mac-server.svg)

### Android

1. Download `Note-<version>-android.apk` from the [latest release](../../releases/latest) on your phone and open it.
2. Android asks to allow installing apps from your browser. Allow it once.
3. Open Note, type your server address under **Choose your notes server**,
   tap **Save** and sign in.

### iPhone and iPad

There's no App Store app. Note installs from Safari as a home-screen app
instead. It opens full screen, keeps your notes on the phone and works
offline, like the other apps.

1. Open your server address (`https://notes.example.com`) in **Safari**.
2. Tap the **Share** button, then **Add to Home Screen**, then **Add**.
3. Open **Note** from your home screen and sign in.

> Use the home-screen icon, not a Safari tab. Safari can clear a website's
> data if you haven't visited it for a few weeks; home-screen apps keep their data.

To switch the Mac or Android app to another server later, use **Change…**
next to the server name on the sign-in screen. Each server keeps its own copy on the device, so
notes never get mixed up.

---

## Updating

| What                   | How                                                                                                                                                                                                                                       |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Server**             | Coolify: open the app and click **Redeploy**. Plain Docker: `docker compose -f docker-compose.selfhost.yml -f docker-compose.caddy.yml pull`, then the same `up -d` as when installing. The database updates itself; your notes are kept. |
| **Browser and iPhone** | Nothing to do. They update with the server.                                                                                                                                                                                               |
| **Mac**                | Updates itself. When a new version is ready, click **Install & Restart**. To check now: **Note > Check for Updates…**                                                                                                                     |
| **Android**            | Download the new APK from the [latest release](../../releases/latest) and install it over the old one. Your notes are kept.                                                                                                               |

## Backups

Everything lives in two Docker volumes:

| Volume             | Holds                            |
| ------------------ | -------------------------------- |
| `note_postgres`    | Your notes, folders and settings |
| `note_attachments` | Images and files you attached    |

Turn on Coolify's scheduled backups, or copy both volumes somewhere else
regularly. Back up **both**: notes without attachments will have broken images.

To check the server is alive, open `https://notes.example.com/health`. It
answers `200 OK` when everything is fine.

---

## Without Coolify

Any Linux machine with Docker works. The included Caddy file gets the HTTPS
certificate for you. Your domain must point at the machine, with ports 80 and
443 open.

```sh
git clone https://github.com/alvaro-escalante/note.git
cd note
cp .env.example .env
```

Open `.env` and fill it in: your email and password, two random secrets
(create each with `openssl rand -hex 32`) and your domain. Then start it:

```sh
docker compose -f docker-compose.selfhost.yml -f docker-compose.caddy.yml up -d
```

Open `https://notes.example.com` (your domain) after a minute. Already run
your own reverse proxy? Leave out `-f docker-compose.caddy.yml` and point the
proxy at port `3000` of the `note` container.

---

## Problems?

| You see                                             | Try                                                                                                       |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Deploy fails with "Set ADMIN_EMAIL"                 | You skipped Step 2. Add both variables and deploy again.                                                  |
| "Invalid environment configuration: ADMIN_PASSWORD" | The password is shorter than 12 characters.                                                               |
| "Invalid environment configuration: SESSION_SECRET" | Plain Docker: `SERVICE_PASSWORD_64_SESSION` in `.env` is empty or too short.                              |
| Browser shows a Coolify or proxy error page         | The app is still starting. Wait a minute, then reload.                                                    |
| An app says it can't reach the server               | Check the address starts with `https://` and opens in a browser.                                          |
| Sign-in fails with the right password               | The account was created on the first start. If you changed `ADMIN_*` afterwards, use the original values. |

---

## For developers

Working on the code, local development and releasing are in
[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md). How the code is organised is in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## License

Copyright (C) 2026 Alvaro Escalante

Note is free software under the [GNU Affero General Public License v3.0](LICENSE)
(AGPL-3.0-only). You can use, change and share it. If you run a changed
version for other people over a network, you must offer them its source code
under the same license.
