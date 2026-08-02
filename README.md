# Wintel Alert Suppression Portal

This project provides:

- An Azure Static Web Apps HTML/JavaScript frontend.
- A managed Azure Functions API using the Node.js v4 model.
- Microsoft Entra sign-in through Azure Static Web Apps.
- A `wintel_requester` custom role check.
- Secure server-side forwarding to the Logic App.
- Up to 20 hostnames per request.
- Immediate per-VM success and failure results.

## Project structure

```text
app/
  index.html
  unauthorized.html
  app.js
  styles.css
  staticwebapp.config.json

api/
  src/functions/submitSuppression.js
  package.json
  host.json
  local.settings.example.json
```

## 1. Create a GitHub repository

Create an empty repository, for example:

```text
wintel-alert-suppression-portal
```

Upload the contents of this folder to the repository root.

Do not commit a real Logic App callback URL.

## 2. Create the Azure Static Web App

In Azure Portal:

1. Search for **Static Web Apps**.
2. Select **Create**.
3. Select the subscription and resource group.
4. Enter a name such as `swa-wintel-alert-suppression`.
5. Select GitHub as the deployment source.
6. Select the repository and `main` branch.
7. Use these build settings:

```text
App location: /app
API location: /api
Output location: leave blank
```

Azure creates the GitHub Actions workflow automatically.

## 3. Configure the Logic App URL

Open the Static Web App:

```text
Settings → Environment variables → Production → Add
```

Add:

```text
Name: LOGIC_APP_CALLBACK_URL
Value: <complete Logic App HTTP POST URL>
```

Also add:

```text
Name: ALLOWED_ROLE
Value: wintel_requester
```

Apply the change.

The callback URL is read only by the backend API through `process.env`.
It is never exposed in browser JavaScript.

## 4. Give users the Wintel role

Open:

```text
Static Web App → Settings → Role management → Invite
```

Choose Microsoft Entra ID and assign:

```text
wintel_requester
```

Share the generated invitation link through Teams or another approved internal channel.

## 5. Test

Open the Static Web App URL, sign in, and submit:

```text
WINBASTION2
```

Use a start time at least 45 minutes in the future.

The result page displays:

- Request ID
- Submitted, successful, and failed counts
- Azure VM, subscription, resource group, and rule name
- Failure stage and reason for each unsuccessful hostname

## Security notes

- The browser calls only `/api/submitSuppression`.
- The Logic App callback URL is an API environment variable.
- The API derives requester identity from `x-ms-client-principal`.
- The browser cannot provide or overwrite requester identity.
- Production should use a tenant-restricted custom Microsoft Entra provider if external Microsoft accounts must be prevented from signing in.
