# Plan: roles, share links and unit comparison (F19, F11, F12)

- **Owner:** Harsh Pathak
- **Status:** F19 and F11 are in `develop` (commit `9984be5`). F12 is built with sample units
- **Written:** Friday 25 December 2026, 3:30 PM
- **Source:** the team handover (BRD and FRD), prototype version 3, the team plan
- **Confirmed by Harsh:** we also build F11 and F12, after F19.

## 1. What we build

| Feature | In one sentence | First version | Complete |
|---|---|---|---|
| **F19** Roles and link access | Each person sees and does only what their role allows, and the server checks it each time | Fri 7:30 PM | Sat 12:30 AM |
| **F11** Export and share * | A team member sends a link, and a buyer opens the home on a phone with no account | | Sat 12:30 AM |
| **F12** Unit comparison * | A buyer sees two units of one building side by side | | Sat 2:30 AM |
| Test of F18 | Harsh tests the sign-up and invitations of Jaydev | | After Fri 11:00 PM |

F19 comes first. Jaydev, Dipali and Het need it, and it is on the main path of the demo.

**Not now:** roles that a business makes itself, sending emails, WhatsApp Business API, comparing two builders.

## 2. Approaches for the role check

| Way | Good | Bad |
|---|---|---|
| **A. The rules in one Python file, one check function (chosen)** | Easy to read and test. The file looks like the table in the FRD | A new role needs a code change. We do not need new roles |
| B. The rules in database tables | A business could make its own roles | "Not now" in the team plan. More tables, more bugs |
| C. Rules inside Postgres (row level security) | Very strong | Hard to debug. All of the team must learn it tonight |

## 3. The rules

### What each role can do (FRD, section 1)

| Action | Owner | Admin | Architect | Executive | Agent |
|---|---|---|---|---|---|
| Open the projects that they can access | Yes | Yes | Yes | Yes | Yes |
| Share links with their own referral code | Yes | Yes | Yes | Yes | Yes |
| Work on leads | Yes | Yes | No | Yes | Yes |
| Try furniture and colours | Yes | Yes | Yes | Yes | No |
| Add a plan, correct it, create a 3D view | Yes | Yes | Yes | Yes | No |
| Choose the executives of a project | Yes | Yes | Yes | No | No |
| Choose the agents of a project | Yes | Yes | No | Yes | No |
| Set who can open a link, and the price | Yes | Yes | No | Yes | No |
| Create a booking record | Yes | Yes | No | Yes | No |
| See the activity of other people | Yes | Yes | No | Yes | No |
| Invite agents | Yes | Yes | No | Yes | No |
| Invite executives and architects | Yes | Yes | No | No | No |
| Invite admins | Yes | No | No | No | No |

### Which projects and leads each role sees

| Role | Projects | Leads |
|---|---|---|
| Owner, Admin | All of the business | All of the business |
| Architect | All of the business | None |
| Executive | Those they made or received | Their own, and those of the agents they invited |
| Agent | Those they received | Only their own |
| Individual | Their own homes | None |
| Room Tour 3D admin | None. They see the requests of new businesses | None |
| Buyer | Only what a link shows | None |

### The order of the check, for each request

1. Is the person signed in? If not: **401**, "Sign in first."
2. Is the project in a business of this person? If not: **404**, "We cannot find this project." It does not say that the project exists.
3. Can this person open this project? If not: **403**, "You have no access to this project."
4. Can the role do this action? If not: **403**, "Your role (Agent) cannot do this."

We read the role from the database each time. So a change of a role or an access works at once.

## 4. How it works in the code

### The server (Python)

| File | What it holds |
|---|---|
| `app/permissions.py` | The roles, the table above, and the check functions. No other file decides about roles |
| `app/routers/access.py` | F19: my role, team list, people of a project, link access |
| `app/routers/share.py` | F11: make a link, open a link |
| `app/seed.py` | Two sample businesses with people of each role |
| `tests/` | The tests of section 7 |

The other developers write one line in their endpoint. It checks the sign-in, the business, the
project and the role, and it refuses by itself:

```python
from app.access import ProjectAccess, ProjectFor
from app.permissions import Action

@router.put("/projects/{project_id}/plan")
def save_plan(at: ProjectAccess = Depends(ProjectFor(Action.EDIT_PLAN))):
    at.project, at.user, at.role
```

| Helper in `app/access.py` | For |
|---|---|
| `ProjectFor(Action.X)` | Each endpoint with a `project_id` |
| `OrganizationFor(Action.X)` | Each endpoint with an `organization_id` |
| `visible_projects(user)` | Jaydev: the list of projects. Add filters to it |
| `people_below(db, user, organization_id)` | Dipali and Het: the ids of the people whose leads and results this person may see |
| `visitor` | A page that also opens with no sign-in |

### The tables

| Table | Fields | Where |
|---|---|---|
| `users`, `organizations`, `memberships`, `invitations`, `sessions` | See `app/models.py` | Jaydev |
| `projects` | name, address, organization_id **or** owner_user_id, created_by, **access** (private, people, anyone), is_sample | **Harsh, first version.** Jaydev adds the fields of F17 |
| `project_people` | project_id, user_id | Harsh |
| `project_emails` | project_id, email. For "Only some people" | Harsh |
| `referral_codes` | code, one for each person in each business | Harsh. So `memberships` needs no change for it |
| `share_links` | key, project_id, user_id, referral_code. One for each person and project | Harsh. F11 adds unit_id |

- The role is on `memberships`, not on `users`. One agent can work for two builders (still needs a change by Jaydev).
- The home of an individual is a project with an `owner_user_id` and no business. Then one access rule works for everybody.

### The endpoints (Abhishek must agree)

| Endpoint | What it does |
|---|---|
| `GET /auth/me` | Exists, from Jaydev: my name, my business, my role |
| `GET /projects` | The projects I can open, each with the actions I can do |
| `GET /organizations/{id}/members` | The team: person, role, invited by |
| `GET /projects/{id}/people` | Executives, agents and the access setting |
| `PUT /projects/{id}/executives`, `PUT /projects/{id}/agents` | Choose the people |
| `PUT /projects/{id}/access` | Private, some people, or anyone. With the list of emails |
| `POST /projects/{id}/share-links` | My link for this project or one unit |
| `GET /shared/{key}` | Opens a link. **No sign-in needed** |

### The share link

The link looks like `/s/KIM-4F7Q.<32 random characters>`. It ends with a letter or a digit, because some chat apps cut a `-` off.

- The random text is long, so nobody can guess it (FR-11.4).
- The referral code is part of the key, and the server looks up the full key. So nobody can change the code in the link to take the lead of a different agent.
- The access is on the project, not on the link. "Private" closes all links at once, also the old ones (FR-19.5).

| The visitor opens | The server answers | The page shows |
|---|---|---|
| A correct link, "Anyone" | 200 | The home |
| A project that is private | 403 | "This home is private". No names |
| "Only some people", not signed in | 401 | The sign-in |
| "Only some people", email not in the list | 403 | "The builder shared this home with some people only" |
| A wrong link | 404 | "This link does not work", and a button that opens the sample home |

The answer never has the team, the email list or the leads in it.

### The screens (Next.js)

| Screen | Notes |
|---|---|
| Side menu for each role | The one `SidebarNav`, with only the modules of the role, and below them the pages of the sample home. On a phone it is a drawer, because `DESIGN.md` section 16 allows no bar at the bottom |
| "Not for your role" page | For a person who types the address of a different panel |
| Team page | Each person, their role, who invited them. "Invite people" opens `/invitations` of Jaydev |
| "People and access" tab in a project | The access setting, the executives, the agents |
| Share window | Copy the link, WhatsApp, warning if the project is private |
| Shared page `/s/<key>` | No side menu. The 3D home of Hardik, watermark with project and referral code, "Estimate" label |
| Compare table, on the shared page | Two units, the same facts in the same order, a mark on the differences, "Not available" for a missing fact |

All screens follow `DESIGN.md`: loading, empty and error states, dark first, and a check at 360 and 390 px.
Modules of other people show an "In work" page until they are ready.

## 5. Steps

**F12, Friday 25 December, 6:15 PM.** Built with sample units, as Hardik and Harsh agreed ("start with mock").
It is on the page of the shared link, below the 3D home. No new endpoint and no new table. Tested together with
`develop` of 6:02 PM (visits and requests from share links, by Dipali): 356 API tests, 60 web tests, the build,
and Chrome on a laptop, a tablet width and 375 px. We made 17 wrong changes on purpose, and the tests found each one.

What we decided:
- The units of one link are one `Building`, so two builders are never on one screen.
- A link that opens one home shows no comparison. Today that is the link of a person who works alone.
- A missing fact is not a difference. The mark follows the text that the buyer sees.
- No page `/compare`: the server gives no account the role "buyer", so nobody can open that part of the menu.
  A buyer needs no account (FRD, section 1).

What is open: the real units. Change only `buildingOf` in `src/features/F12/sample-units.ts`.

**State on Friday 25 December, 5:35 PM.** Steps 1 to 6 work together with `develop` (sign-in and
invitations of Jaydev, frame of Hardik, leads and activity of Dipali, rooms of Dev): 351 API tests, 41 web
tests, the build, and one walk through each role in Chrome (laptop and 375 px).
A copy with 8 deliberate security mistakes: the tests found each one. Not tested on a real phone, and not on
the hosted app.

Claude's own work for all steps is about one hour in total. This is an estimate: it includes the tests
and one look in the browser. The rest of the time is waiting for other parts, for a yes to each commit,
and for the deployment.

| # | Step | Needs | Ready by |
|---|---|---|---|
| 1 | `permissions.py` and its tests. Merge it early, because three people need it | **Done** | Fri 4:30 PM |
| 2 | Five tables, sample businesses | **Done** on the local database | Fri 5:30 PM |
| 3 | Endpoints of F19 and their tests | **Done.** Abhishek must agree the endpoints | Fri 6:30 PM |
| 4 | Side menu, blocked page, team page, "People and access", first shared page and share window | **Done.** Hardik says yes to the change in the shell | Fri 7:00 PM |
| 5 | The real sign-in is connected. **First version on the hosted link** | Our merge into `develop`, and the server | Fri 7:30 PM |
| | *Check 1 at 7:45 PM, dinner to 9:30 PM* | | |
| 6 | F11: share window, shared page, private page, watermark, pictures of one room or all rooms | **Done** with the sample home. The real home comes when a project stores its rooms | Fri 11:00 PM |
| 7 | Test the sign-up of Jaydev (F18) | F18 complete at 11:00 PM | Fri 11:30 PM |
| 8 | All checks on a real phone and on the hosted app. Clips in the share window. **F19 and F11 complete** | Our merge into `develop`, clips of Dhruvi (F10) | Sat 12:30 AM |
| 9 | F12: compare table with size, room sizes, price, floor | **Done** with sample units. The real units come from F1 and F17 | Sat 1:30 AM |
| 10 | F12: main door direction, sun and airflow in the table | **Done** with the functions of Dev | Sat 2:30 AM |
| 11 | Spare time: bugs, then the extras of section 9 | | Sat 4:00 AM |
| | *No new features after 4:00 AM. Test and correct to 7:00 AM. Last merge 9:00 AM* | | |

**If we are late, remove in this order:** images of 4 positions, sun and airflow in the comparison,
"Only some people". Never remove: the role check, "Private" and "Anyone", the share link with the referral code.

## 6. Nobody waits

| We wait for | What we do until then |
|---|---|
| Sign-in of Jaydev | Sample people. A "view as" switch that works only on a laptop, never in production |
| Project tables of Jaydev | The same tables on the local database |
| 3D view of Hardik | The sample home that is in the repo |
| Sun and airflow of Dev | "Not available" in the table |

## 7. How we prove that it works

| Test | What it proves |
|---|---|
| The table of section 3: 13 actions for 5 roles, 65 checks | The code has the same rules as the FRD |
| Person of builder A opens a project of builder B: refused | FR-17.9, risk RK-6 |
| Kim and Leo are agents of one builder: neither sees the leads of the other | F19, criterion 4 |
| Kim works for two builders: the correct code and role for each one | FR-18.9 |
| "Anyone" changes to "Private": the old link is closed | F19, criterion 2 |
| An agent tries to change a home: refused, with the reason | F19, criterion 1 |
| **Each endpoint of the API has a role check, or is on a short public list** | Finds an endpoint where a developer forgot the check. Tried on 25 December: it works with our FastAPI version |

The last test is important. It covers the endpoints of the full team, not only ours.
We ask Abhishek to add it to `npm run check` and to `SECURITY.md`.

Automatic tests use only the local database, never the shared one.

## 8. Problems that we found, and who must know

| # | Problem | Effect | Solution | Who |
|---|---|---|---|---|
| 1 | **Solved by Jaydev:** the web app forwards `/api` to the API. Before: the web app is on `vercel.app`. If the API is on a different domain, the sign-in cookie is a third-party cookie | Safari on an iPhone blocks it. Sign-in works on a laptop and fails on the phone of a judge | The web app and the API on one domain, or the web app forwards `/api` to the API | Jaydev, Mangesh |
| 2 | The API permits 120 requests a minute, and 10 sign-ins, for one IP address. Behind a proxy it sees only the address of the proxy | All users count as one person. **Seen in our own test:** about 10 people in one minute got "Too many requests" | Trust the proxy header, and use a higher limit for the demo | Abhishek, Mangesh |
| 3 | Several people make tables in one shared database from their own branches | The database setup of other laptops stops with an error | Each person uses the local database. Only `develop` changes the shared one | All |
| 4 | The side menu has one fixed list, no phone version, and shows for each visitor | A buyer sees the menu of the team. On a phone it takes much of the screen | We change the shell in step 4 | Hardik |
| 5 | One plan makes all units, so two units have the same sizes | The simple comparison shows only a different price and floor. It looks weak in the demo | Add direction and sun (step 10). Ask Dev early | Dev |
| 6 | We do not verify email addresses | A person can sign up with the email of someone else and open an "Only some people" link | Known limit for the hackathon. We say it if a judge asks | Mukund |
| 7 | **Solved by Abhishek:** the database setting has one name, `DATABASE_URL` | | | |
| 8 | The API tests make and empty a database next to the one in `.env` | With the shared database in `.env`, tests run on the shared server, and two people disturb each other | Use a local database in `.env` for tests | All |
| 9 | **Solved by the team:** the sign-in is in `develop`. Our migration is now number `0005`, after the `0004` of Dipali | | | |
| 9b | Two endpoints of Dev use one shared builder key (`PUT /homes/{id}/settings`, `POST /homes/{id}/choices`) | They have no role check yet | `ProjectFor`, when a home belongs to a project | Dev, Harsh |
| 10 | Two menus for each role: ours (from the sign-in) and the one of Hardik (from the address `/architect`, branch `feat/projects-hardik`) | One file conflicts: `app-shell.tsx` | **Joined and tested** on `roles-permissions-harsh`. His frame, logo and pages stay. A signed-in person gets the menu of their role, and "View as" shows only with no sign-in. His sample person leaves the menu. "Add a plan" opens his `/architect/add` for each role that can add a plan. The `/projects` page has the real data. His `/architect/projects` still exists: Hardik decides if it stays | Hardik, Harsh |

## 9. For the demo

**The moment to show (about 40 seconds):**
1. A judge opens the link of Kim on their own phone. The home opens with no account.
2. The executive changes the project to "Private". The judge opens the link again: "This home is private".
3. Kim tries to change the home. The server refuses: "Your role (Agent) cannot do this."

**Extras, only after F19, F11 and F12 are complete, and only if Mukund says yes.** They are not in the FRD.
- A QR code in the share window. Each judge opens the home on their own phone in one scan.
- A picture and a title when the link shows in WhatsApp. A private home shows no picture.

## 10. Open questions

| # | Question | Who | Until then |
|---|---|---|---|
| 1 | Can `memberships` hold one user in two organizations? | Jaydev | Our code reads the role in one place, so only that place changes |
| 2 | Is our `projects` table good as the base of F17? | Jaydev | We use it. He can add fields |
| 4 | Which home format: centimetres or metres? | Abhishek, Hardik | One small function reads the home, so only that function changes |
