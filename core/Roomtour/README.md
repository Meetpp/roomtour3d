# Team Top Table — app

Monorepo with two apps:

| Folder | What it is | Runs on |
|---|---|---|
| `apps/web` |  Next.js + Tailwind + shadcn/ui | http://localhost:3000 |
| `apps/api` | FastAPI (Python) | http://localhost:8000 |

npm workspaces manage `apps/web`. The Python API is not an npm workspace, so the
root scripts start it for you.

## First time setup

1. Install Node 20 or newer.
2. Install [uv](https://docs.astral.sh/uv/) for the Python side:
   ```
   curl -LsSf https://astral.sh/uv/install.sh | sh
   ```
3. Copy the environment file and fill it in:
   ```
   cp .env.example .env
   ```
4. Install everything:
   ```
   npm run setup
   ```

## Database

PostgreSQL runs on this machine, on `localhost:5432`: the API on the laptop and the API in Docker
use the same database. Set `POSTGRES_USER`, `POSTGRES_PASSWORD` and `POSTGRES_DB` in `.env`, use the same
values in `DATABASE_URL`, then:

```
npm run db:up        # check that PostgreSQL answers on port 5432
npm run db:migrate   # create or update the tables; run it again after a pull
npm run db:sample    # optional: two sample builders with people of each role. Set SAMPLE_PASSWORD first
```

API tests use their own database, `<name>_test`: `npm run test:api`.

For AWS RDS, set `DATABASE_URL` to the RDS endpoint with `?sslmode=require`
and run `npm run db:migrate`.

## Sign-in

Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` to create the Room Tour 3D admin.
Pages: `/signup`, `/login`, `/team` (invite links), `/admin/approvals`.
The app sends email only with `EMAIL_ENABLED=true` in `.env`. Without it, nothing is sent.
"Forgot password" sends a link by email. Without `SMTP_` settings the emails go to a mail catcher:
run `npm run mail:up` and open http://localhost:8025. It sends nothing to a real address.
The look of every email is in `apps/api/app/email_template.py`.
To require a signed-in user in the API, use `current_user` from `app/security.py`.

To test on a phone, add your laptop's IP to `DEV_ORIGINS` and
`http://<ip>:3000` to `CORS_ORIGINS`, and open the app at that address.

## Run both apps

```
npm run dev
```

The web app opens at http://localhost:3000 and shows whether the API answers.

Run one app on its own:

```
npm run dev:web
npm run dev:api
```

## Check before you merge

```
npm run check
```

This type checks the web app, runs its tests and imports the API. If you changed the API, also
start the database and run `npm run test:api`.

## Docker

An alternative to the commands above. You do not need it.

```
npm run docker:up
npm run docker:down
```

## Run on the server (EC2)

The API and PostgreSQL run together on one machine, from `docker-compose.prod.yml`.

1. Install Docker with the Compose plugin, and get the code.
2. Run `cp .env.example .env && chmod 600 .env`. Then set in `.env`:
   - `POSTGRES_PASSWORD`: make one with `openssl rand -hex 24`.
   - `FRONTEND_BASE_URL` and `CORS_ORIGINS`: the address of the web app.
   - Serve the web app over HTTPS. Without it, the browser refuses the sign-in cookie.
   - `S3_BUCKET_NAME` and `AWS_REGION`. Give the machine an IAM role and leave both AWS keys
     empty. Set the metadata hop limit of the machine to 2, or the container cannot use the role.
   - `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET`. Without them, the page
     "Plan and payment" says "Payments are not set up yet", and nobody can pay.
   `ALLOWED_HOSTS` is in `docker-compose.prod.yml`. Change it there if the API gets a new address.
3. Run `docker compose -f docker-compose.prod.yml up -d --build`. The API creates or updates the
   tables each time it starts.
   After a change in `.env`, run this command again. It does not contain the web app, so when the code
   is new, also build and start the web app again.

4. nginx stands in front of the web app and the API. Each `location` with a `proxy_pass` needs these
   lines. Without the second one, all visitors share one limit of sign-in requests:

   ```nginx
   proxy_set_header Host $host;
   proxy_set_header X-Forwarded-For $remote_addr;
   proxy_set_header X-Forwarded-Proto $scheme;
   ```

5. The page "We will be back soon" is `apps/web/public/maintenance.html`. nginx shows it while the web app
   is down, so it is one file with everything inside. Put this in the `server` block of the web app, with the real path of
   the code, then run `sudo nginx -t && sudo systemctl reload nginx`:

   ```nginx
   error_page 502 503 504 /maintenance.html;
   location = /maintenance.html {
     root /path/to/the/code/apps/web/public;
     internal;
     add_header Cache-Control "no-store" always;
   }
   ```

   Its source is in `apps/web/maintenance/`, and it uses the house of the landing page. After a change there, run
   `npm run build:maintenance -w @toptable/web`. To look at it, open http://localhost:3000/maintenance.html.

- The mail catcher holds the emails of "Forgot password". Read them only through SSH:
  `ssh -L 8025:localhost:8025 <user>@<server>`, then http://localhost:8025. Never open port 8025 and
  never put it behind nginx: a person who sees the links can take over any account.
  For real email, set `EMAIL_ENABLED=true` and the five email settings in `.env`. Then set `EMAIL_CONFIRMATION=true`: a new
  account starts only after the person opens a link in our email. Never turn it on with the mail
  catcher, because then nobody can sign up.
- Payments: at Razorpay, in Test mode, add a webhook with the event `order.paid`, the address
  `https://api.twinnest.homes/billing/webhook` and the secret from `RAZORPAY_WEBHOOK_SECRET`.
  `https://twinnest.homes/api/billing/webhook` works too: the web app passes it on to `NEXT_PUBLIC_API_URL`.
  To see if the server has its values, run this. It changes nothing:

  ```bash
  curl -X POST -H "X-Razorpay-Signature: $(printf '0%.0s' {1..64})" -d '{}' https://api.twinnest.homes/billing/webhook
  ```

  "This event is not genuine." means that all three values are there. Then pay one time with a test
  card, to see that they are right. "Payments are not set up yet." means that a value is missing, or
  that the key is not a test key (`rzp_test_...`).
- Two-step sign-in (2FA) sends a code through the same email settings. It is off at the start. The Room Tour 3D
  admin turns it on for every account under Security, with no test email first: send a real email before
  you turn it on. While it is on and the emails stop, nobody can sign in.
  To turn it off without a sign-in: `docker compose -f docker-compose.prod.yml exec api python -m app.two_factor_off`.
- `NEXT_PUBLIC_SUPPORT_EMAIL` is the contact for a business that waits. The web build reads it.
- In the security group, never open port 5432. Open port 22 only for your own IP address.
- Do not open ports 3000 and 8000 either. Visitors come in through nginx on 80 and 443.
- `docker compose down` keeps the data. `docker compose down -v` **deletes the database**.
- PostgreSQL uses the password only when it creates the database the first time. A later change
  in `.env` does not change it.

## Add to the API

Put one file per feature in `apps/api/app/routers/`, then include its router in
`apps/api/app/main.py`. `health.py` is the example.

## Add to the web app

Put every call to the API in `apps/web/src/api.ts`. Components call those
functions, never `fetch` directly.

## Branches

- `main`: stable code, the deployment target.
- `develop`: feature branches are merged here.
- `feature-<name>`: your work. Create it from `develop`.

```
git switch develop && git pull --no-rebase
git switch -c feature-<name>
```

Merge into `develop` after `npm run check` passes. Merge `develop` into `main`
only when it is stable.

## Secrets

Never commit a key, a token or a password. Put them in `.env`, and add only the
name to `.env.example`.

## API security

`apps/api/app/security.py` holds the rules for the whole API: CORS, allowed hosts,
security headers, request size, rate limits and safe errors. The limits are in `.env`.

- An upload or AI endpoint also needs `@costly_limit`. The example is at the top of that file.
- Raise `HTTPException(status, "text for the user")` for an error. The body becomes
  `{ "message": "..." }`. Wrong input gives 400.
- On the hosted server, set `APP_ENV=production`, `CORS_ORIGINS` and `ALLOWED_HOSTS`.
  Behind a proxy, also set `FORWARDED_ALLOW_IPS` to the address of the proxy as a real
  environment variable, or all users share one rate limit.
  That proxy must replace the `X-Forwarded-For` header of the visitor, not keep it. Next.js keeps
  it, so a visitor can pretend to have a new address. The limit of 10 wrong passwords for each
  email does not depend on the address.
- Login, sign-up and invite links use `@sign_in_limit`. A secret never goes in an address: send it
  in the body, or put it after `#` in a link.

## Design

The design rules for the web app are in [DESIGN.md](DESIGN.md). They are binding.
Run `npm run dev` and open http://localhost:3000/design to see every token and component.
