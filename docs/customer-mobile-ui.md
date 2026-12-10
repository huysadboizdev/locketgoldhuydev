# Customer navigation and history UI

Updated 2026-12-10.

- Dashboard help now lives in the header. Its free-trial badge and support/guide dialogs still work; no floating launcher covers the history footer.
- Mobile navigation has four primary pages (overview, Gold, Pro, orders) and a More dialog for frames, Netflix, wallet, DNS, feedback and account. The theme switch moves into that dialog on mobile.
- Pro comparison cards keep price, duration and purchase action above an expandable benefits/gifts section on mobile. Desktop retains full comparison content. Inactive wizard step labels collapse visually on small screens and remain available to assistive technology.
- Orders, wallet, activation history and key history share pagination with 5/10/15 rows and a default of 5. Changing page size resets the offset and rejects obsolete responses. QR recovery retains its previous 30-order search window independently from visible history rows.
- DNS and eligible paid iOS Pro orders share four numbered installation steps: open the supplied link in Safari, install the downloaded profile, trust the matching certificate, then reinstall Locket and sign back in. Only these steps were paraphrased from [the reference guide](https://heylocket.xyz/install-guide); shop download links remain unchanged. The PC QR card stays on desktop.
- Confirmed iOS Pro orders explicitly tell customers that Admin will send their DNS link through the Zalo/Facebook contact they supplied. All four DNS installation steps are expanded after confirmation and in order details; completed orders remind customers to check their messages. Creating an unpaid QR does not reveal the post-payment guide. The regular DNS page keeps its compact expandable steps.

## Verification

- `npm.cmd test`: 451 tests passed.
- `npm.cmd run build`: TypeScript and production build passed.
- `scripts/customer_mobile_ui_check.cjs`: 32 browser scenarios passed across Chromium/WebKit, mobile/tablet/desktop, including one-row mobile headers, More navigation, trial offers, disclosures, page-size changes and unobstructed pagination.
- `scripts/theme_toggle_check.cjs`: 20 browser scenarios passed for light/dark switches on the home page and dashboard.
- `scripts/pro_catalog_check.cjs`: 32 catalog/detail scenarios passed, including keyboard purchase controls, disclosure content, modal close and confirmation controls.
- Pro DNS notice follow-up: 41 focused frontend tests, a production build and 24 Chromium/WebKit installation scenarios passed. Coverage includes the confirmed Coin flow, an unpaid QR, Pro status/platform gates and all four expanded steps.
- Browser checks intercept API calls with synthetic responses and block external writes. Set `PLAYWRIGHT_MODULE` to the installed Playwright module and `ADMIN_PREVIEW_URL` to a local production preview before running them.

Backend data, prices and fulfillment are unchanged. Deployment follows the existing pull-request/main workflow.
