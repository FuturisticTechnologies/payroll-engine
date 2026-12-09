# UI Backlog

## 1. Standardise API error messages
Components show raw `HttpErrorResponse` text, and pay run validation errors (422), where `detail` is an array, aren't turned into readable messages. Add one shared error mapper that gives clear messages for validation, permission, conflict, server and network errors, and use it across the app.

## 2. Consolidate API URL handling and request authentication
The base URL interceptor only matches URLs starting with `api/`, but the services build their own full URLs, so it never applies. Handle base URLs in one place, and replace the substring matching that decides which requests get auth headers with reliable matching against the API base URL.

## 3. Improve sign-in and session expiry
Users aren't told why they were signed out, and login always redirects to `/framework`. Show a session-expired message and return users to the page they requested. Show different errors for bad credentials, disabled accounts and an unreachable server, and remove the prefilled admin email and milestone wording.

## 4. Make the UI permission-aware
The permissions returned at login are discarded, so every user sees every page and action, including when signed out. Store the permissions, use them to control navigation, routes and actions, and show an "Access denied" view for restricted pages.

## 5. Add reusable loading, empty and error states
Each page handles these states differently, and none offers a retry. Create shared state components with a retry action and apply them to the employees and health pages as the first consumers.

## 6. Standardise money, date and code formatting
Currency formatting is local to the pay runs component, date formats are inconsistent, and codes such as pay frequency and status are shown raw. Add shared pipes for UK currency, UK dates and catalogue labels.

## 7. Make the app shell responsive and navigable
On small screens the sidebar stacks above the content and pushes it down. Add a collapsible navigation menu, a skip-to-content link, focus management on route change, page titles for each route, and a "Page not found" view in place of the silent redirect.

## 8. Improve form accessibility and validation feedback
The login and pay run forms disable the submit button without saying what is wrong. Add inline field errors linked to their inputs, required-field indicators, visible focus styles and screen reader announcements for submission results.

## 9. Make frontend tests and linting block CI
CI ignores test failures with `|| true`, only the app shell has tests, and there is no lint step despite the job name. Add linting, make lint and tests blocking, and add unit tests for the auth service, route guard and auth interceptor.

## 10. Rebuild the dashboard around live data
Several dashboard cards contain fixed milestone, security and idempotency text, and all failures share one error signal that only appears in the milestone card. Show useful live information such as the latest pay run, its totals and the employee count, with independent loading and error states and links to the related pages. Hide widgets the user isn't permitted to see.

## 11. Add tenant onboarding and fix tenant permission handling
Users without `tenants:manage`, such as payroll admins, see the whole Framework page fail because the tenant request is forbidden. Keep the catalogue visible for these users, and add a validated create-tenant form for authorised users that handles duplicate slug errors.

## 12. Add a create employee form
Employees can't be added in the UI; the empty state tells users to call the API and links to a localhost docs page. Add a form with National Insurance number and tax code validation, NI categories from the framework catalogue, duplicate handling and an `Idempotency-Key`.

## 13. Add employee search, filtering, sorting and paging
The employee list has no way to find a record and silently stops at the API's default of 100. Load further records using `limit` and `offset`, and add search, status filtering, column sorting and paging. Make it clear when search and sorting cover only the records loaded so far.

## 14. Add an employee detail page and protect sensitive data
There is no employee detail view, and full National Insurance numbers are shown in the list. Add a deep-linkable detail page, and mask NI numbers in both views with a deliberate reveal action on the detail page.

## 15. Add employment contract management
The UI has no way to view or create employment contracts, although pay runs depend on them. Add contract history and a create form to the employee detail page, with catalogue-driven options, date and salary validation, and clear messages for overlapping or duplicate primary contracts.

## 16. Improve pay run defaults and validation
The form is prefilled with fixed June 2026 values and allows up to 53 periods for every frequency. Suggest sensible current defaults, limit the period number by frequency, and validate date order and that the payment date falls in the tax year. Warn about duplicate adjustments, and reject amounts with more than two decimal places instead of silently rounding them.

## 17. Add pay run review and safe retry
A pay run is created on a single click, and every submission gets a new idempotency key. Add a review step showing the period, employee scope and adjustments, prevent double submission, and reuse the key when retrying an unchanged request after a failure.

## 18. Create a pay run detail page
Run details share a single large component with the create form and history, and a specific run can't be linked or bookmarked. Move the details into a routed page with smaller components, and let users view and copy full ledger hashes.

## 19. Show employee pay line evidence
The API returns each line item's origin, a trace for every figure and a reconciliation flag, but the UI shows only item chips. Add an expandable view for each employee showing gross pay, how each figure is made up, where each item came from, and a clear warning for any line that doesn't reconcile.

## 20. Add a pay run reconciliation report
The reconciliation API has no UI. Add a report showing stored and derived totals, disagreements and variances against the previous period, with an adjustable threshold and highlighted breaches. Include authenticated CSV download and explain why export is refused when totals don't tie back.
