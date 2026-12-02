"""Work breakdown for the TURHC Connect overhaul.

T(name, d, kids, key, pred, note, seq)
  d     working days for a leaf (0 = milestone)
  kids  child tasks (makes it a summary)
  key   symbolic id for dependencies
  pred  list of keys this task follows (finish-to-start)
  seq   children run one after another (default True)
"""


def T(name, d=1, kids=None, key=None, pred=None, note=None, seq=True):
    return {"name": name, "d": d, "kids": kids or [], "key": key,
            "pred": list(pred or []), "note": note, "seq": seq}


def M(name, key=None, pred=None, note=None):
    return T(name, 0, key=key, pred=pred, note=note)


def feats(*names, d=0.5):
    """Feature/function checklist items under a page."""
    return [T(n, d) for n in names]


def page(name, *features, d=0.25, note=None):
    return T(name, kids=feats(*features, d=d), note=note)


WBS = [
    # ------------------------------------------------------------------
    T("Phase 0 – Mobilise and decisions", key="P0", kids=[
        T("Kick-off: confirm goals, scope and success measures", 0.5),
        T("Decide visual direction (trust blue vs brand colour, frost level, motion)", 0.5,
          note="Mock-ups already produced: frosted blue, brand sidebar, dashboard band, soft tints."),
        T("Decide messaging scope (HR inbox, announcements, comments; staff DMs optional)", 0.5),
        T("Confirm NIS 2027 table (voluntary vs employed-person classes)", 0.5),
        T("Prioritise new-feature backlog with HR and payroll", 0.5),
        T("Set up staging stack in Portainer (separate DB copy)", 1),
        T("Automate nightly DB backups and test a restore", 1),
        T("Branching and release process (feature branch → staging → deploy branch)", 0.5),
        M("Milestone: decisions signed off", key="M_P0"),
    ]),
    # ------------------------------------------------------------------
    T("Phase 1 – Discovery and streamlining", key="P1", pred=["M_P0"], kids=[
        T("Page inventory: all 228 routes grouped by module", 2),
        T("Usage review sessions with HR, payroll and managers", 1),
        T("Keep / merge / remove decisions", kids=feats(
            "Merge /documents, /people/documents and /people/team-documents into one Documents area",
            "Fold Administration pages into Settings (single settings home)",
            "Consolidate /contracts register with contracts on employee records",
            "Consolidate payroll employee setup screens into the employee record",
            "Retire /design/shell-mock and other dev-only pages",
            "Rationalise print routes into a shared print layout",
            "Remove duplicate leave entry points (/leave redirects, old bookmarks)",
            "Review rarely used settings for removal or hiding",
            "Sign-off list of removed pages and redirects",
        )),
        T("Information architecture and navigation map", 1),
        T("Breadcrumb rules (section › record › tab) for every page type", 0.5),
        T("In-page navigation rules (tabs, counts, sticky behaviour)", 0.5),
        M("Milestone: IA and streamlining plan approved", key="M_P1"),
    ]),
    # ------------------------------------------------------------------
    T("Phase 2 – Design system and motion kit", key="P2", pred=["M_P1"], kids=[
        T("Design tokens", kids=feats(
            "Primary palette and brand colour handling",
            "Semantic colours (success, warning, danger, info)",
            "Area accent colours (People, Payroll, Leave, Assets, Reports)",
            "Type scale and font pairing",
            "Spacing scale and layout grid",
            "Corner radii and elevation/shadow scale",
            "Frosted-glass surfaces (blur, opacity, fallbacks)",
            "Dark mode token set",
        )),
        T("Motion guidelines (durations, easing, enter/exit, hover lift, reduce-motion)", 0.5),
        T("High-fidelity mock-ups for approval", kids=feats(
            "Dashboard", "List page (People directory)", "Record page (employee profile)",
            "Form page", "Modal and slide-over drawer", "Mobile layouts", d=0.5)),
        M("Milestone: visual design approved", key="M_DESIGN"),
        T("Core components", kids=[
            page("App shell", "Frosted sidebar (expanded/collapsed)", "Mobile navigation drawer",
                 "Page transition animation", "Keyboard shortcuts"),
            page("Top bar", "Breadcrumbs on every page", "Global search button (Ctrl K)",
                 "+ New quick-create menu", "Notification bell", "Profile menu (theme, password, sign out other devices)"),
            page("Page header", "Title, record code and avatar", "Status chips", "Primary action + overflow menu", "Back link to list"),
            page("In-page navigation", "Tabs with counts", "Sticky on scroll", "Overflow for many tabs"),
            page("Modal", "Animated enter/exit", "Focus trap and Esc to close", "Sizes (sm–xl, full)", "Unsaved-changes guard"),
            page("Slide-over drawer", "Right drawer for quick view/edit", "Stacked drawers", "Animated enter/exit"),
            page("Confirm dialog (replaces browser confirm)", "Destructive variant", "Typed confirmation for risky actions"),
            page("Toasts", "Success/error/info", "Undo action"),
            page("Data table", "Sortable columns", "Filters and saved views", "Pagination / infinite scroll",
                 "Row click opens record", "Bulk select and actions", "Column chooser", "Sticky header",
                 "CSV/XLSX export", "Empty and loading states", d=0.5),
            page("Form kit", "Field layout and validation messages", "Sticky save bar", "Dirty-state guard",
                 "Inline help hints", "Multi-step wizard"),
            page("Day-first date picker", "Picker component", "Replace 88 native date inputs across 41 forms",
                 "Date range picker", d=1),
            page("File upload", "Drag-and-drop zone", "Progress and type checks", "Replace native file inputs"),
            page("Cards and KPI tiles", "Hover lift", "Trend arrows and sparklines"),
            page("Charts", "Line/area", "Bar", "Donut", "Sparkline", "Chart theming (light/dark)"),
            page("Chips, badges and avatars", "Status chips", "Avatar with photo upload"),
            page("States", "Skeleton loaders", "Empty states with next step", "Error and 404 pages"),
            page("Command palette restyle", "Recent items", "Actions in palette"),
            page("Print layout", "Shared print header/footer", "Print stylesheet"),
        ]),
        T("Accessibility pass on the kit (keyboard, contrast, screen reader)", 1),
        T("Component gallery page for reference", 1),
        M("Milestone: design kit ready", key="M_KIT"),
    ]),
    # ------------------------------------------------------------------
    T("Phase 3 – Dynamic dashboard", key="P3", pred=["M_KIT"], kids=feats(
        "Greeting, date and organisation context",
        "KPI tiles: headcount, latest pay run, leave awaiting you, contracts ending, assets attention",
        "Headcount trend chart (12 months)",
        "Payroll cost trend chart",
        "Who's out this week strip",
        "Needs-you inbox with inline approve/decline in a drawer",
        "Upcoming: probation ends, contract ends, birthdays, work anniversaries",
        "Announcements panel",
        "Quick actions panel",
        "Role-based layouts (employee, manager, HR, payroll, admin)",
        "Show/hide and reorder widgets",
        "Loading, empty and error states",
        "Performance: parallel loads and caching",
        "Deploy dashboard to staging and production",
        d=1) + [M("Milestone: dashboard live", key="M_DASH")]),
    # ------------------------------------------------------------------
    T("Phase 4 – Page-by-page overhaul (Track A)", key="P4", pred=["M_DASH"], kids=[
        T("People – directory and record", key="A_PEOPLE", kids=[
            page("People directory", "List view with sorting", "Card view", "Filters: status, type, category, department",
                 "Search", "Board members tab", "Export", "Bulk actions", "New person wizard (modal)", "New board member"),
            page("Employee record shell", "Header with avatar, number, role, status", "Tabs: Overview, Contracts, File, Job description, Appraisals, Assets, Payroll, Lifecycle",
                 "Breadcrumb People › Name › Tab", "Actions menu (edit, request leave, new contract, manage access)"),
            page("Overview tab", "Current employment card", "Personal information", "Identity and statutory (NIS, BIR, ID)",
                 "Emergency contacts", "Leave workflow assignment", "Attention items", "Employment span graph", "Timeline panel"),
            page("Edit employee", "Edit in drawer/form", "Validation and conflict handling", "Login email sync and invite"),
            page("Contracts tab", "Contract list", "New contract", "View contract", "Edit", "Amend", "Renew", "Close",
                 "Delete / clean up expired", "Lifecycle: submit, approve, sign, activate", "Document upload and versions",
                 "Mark collected", "Attach job description", "Leave entitlements per contract year"),
            page("Employee file tab", "Required checklist with upload", "Mark not applicable", "Assumption of duty signed",
                 "Bulk upload", "Restore attachment versions", "Review employee update requests", "Remind missing documents", "Print file"),
            page("Letters and correspondence", "Create from template", "Edit draft", "Issue", "Supersede", "Archive",
                 "Acknowledgement reminders", "Employee responses and review", "Retention archive"),
            page("Qualifications, credentials and training", "Qualifications CRUD", "Credentials CRUD with expiry",
                 "Training records CRUD", "Attachments"),
            page("Job description tab", "View current JD", "Print"),
            page("Appraisals tab", "List", "New appraisal", "Edit ratings", "Submit", "Review", "Acknowledge", "Complete", "Cancel"),
            page("Assets tab", "Assigned assets", "Return asset"),
            page("Assignments", "Assignment history", "New assignment", "Reporting override"),
            page("Lifecycle tab", "Start onboarding", "Start offboarding (asset returns)", "Tasks and assignees", "Complete/cancel cases"),
            page("Payroll tab", "Payroll setup inside record", "Payslip preview", "Print payslip"),
            page("Lifecycle hub", "Open onboarding/offboarding cases", "Overdue tasks", "Filter by owner"),
        ]),
        T("Organisation structure", key="A_ORG", kids=[
            page("Structure overview", "KPI tiles", "Hierarchy health", "Leave routing preview", "Tree view"),
            page("Visual org chart", "Drag to set reporting", "Collapse/expand", "Minimize board", "Fullscreen", "Print"),
            page("Departments", "List", "Create", "Edit", "Delete with checks", "Department detail"),
            page("Positions", "Create", "Edit", "Delete with cascade preview", "Reporting line", "Assign employee", "Position detail"),
            page("Job description library", "Create", "Edit", "Import from Word", "Clone", "Activate", "Retire", "Delete"),
            page("Organisation reporting lines (admin)", "Bulk reporting editor"),
        ]),
        T("Leave", key="A_LEAVE", kids=[
            page("Leave workspace", "Queues: HR confirmation, manager approval, assigned to me", "Who's out", "All caught up state", "KPIs"),
            page("Leave request detail", "Approve/decline", "Acknowledge", "Withdraw", "Cancel", "Delete", "Attachments", "Physical document receipt", "Routing trail"),
            page("Request leave", "For me", "For an employee (picker)", "Overlap hints", "Routing preview", "Document upload", "Day calculation with holidays"),
            page("Balances", "Balance roster", "Opening balance edit", "Rebuild balances", "Current-contract entitlements"),
            page("Leave calendar", "Month/week views", "Filters by department"),
            page("Public holidays", "Add", "Deactivate"),
            page("Leave types", "List", "Create", "Edit", "Entitlement rules", "Rebuild after rule change"),
            page("Workflow settings", "Org default approval chain", "Category pipelines", "Forfeiture settings"),
            page("Workflow profiles", "List", "Create", "Create from defaults", "Assign to employee", "Assign to position", "Delete"),
            page("Vacation use-or-lose", "Warnings", "HR queue"),
        ]),
        T("Documents and team", key="A_DOCS", kids=[
            page("Documents hub (merged)", "All documents", "Missing documents + remind", "Expiring documents"),
            page("Letter templates", "List", "Create", "Edit"),
            page("My team (managers)", "Team list", "Team documents"),
        ]),
        T("Contracts register", key="A_CONTRACTS", kids=[
            page("Contracts", "List and board views", "Active/expired filters", "Needs attention (watch 90 days)", "Estimated gratuity exposure", "Expired clean-up"),
            page("Contract workflow settings", "Approval steps", "Signature requirements"),
        ]),
        T("Payroll", key="A_PAYROLL", kids=[
            page("Payroll readiness", "Ready / warnings / blocked", "Filters", "Print ready list", "Issue drill-down"),
            page("Pay runs list", "Status filters", "Workforce filters", "New period", "Supplemental run"),
            page("Pay run overview", "KPI tiles", "Close checklist with next-step button", "Change digest", "Approve (maker-checker)",
                 "Post", "Reconcile", "Close", "Release payslips", "Email payslips", "Delete draft"),
            page("Paysheet", "Bulk variable earnings grid", "Line items add/delete", "Exclude / re-include", "Recalculate", "Export Excel", "Print"),
            page("Payslips", "List with net pay", "Payslip detail", "Print", "Batch ZIP", "PDF", "Delivery status and retry"),
            page("Payments", "Prepare payments", "Batches", "Approve batch", "Generate file", "FCB worksheet", "Mark returned / resolve", "Reconcile"),
            page("ACH (FCB)", "Preview and validation", "Generate / regenerate file", "Bank validation status", "Transaction code handling"),
            page("Salaries", "Salary list", "Salary changes"),
            page("Gratuity", "Monthly accruals", "Settlements: recalc, approve, void, schedule", "Tax remitted", "Paid via pay run"),
            page("Employee payroll setup", "Profile and bank accounts", "Tax profile", "Opening YTD", "Prior employment YTD",
                 "Recurring items", "Tax year overview", "Statutory overrides", "Earning treatment overrides",
                 "Annual PAYE projection", "Tax-year adjustments"),
            page("Payment instructions import", "Preview import", "Commit", "Verify", "Deactivate"),
            page("Payroll settings", "PAYE configuration versions", "NIS classes", "NIS Class Z rates and eligibility",
                 "Health surcharge", "Gratuity policy", "Pay components", "Financial institutions and branches",
                 "ACH settings and participant banks", "Bank export profiles", "Payslip appearance and watermark"),
        ]),
        T("Assets", key="A_ASSETS", kids=[
            page("Asset register", "Standard and advanced views", "Filters", "Attention panel", "Category chart", "Recent activity"),
            page("Asset detail", "Assignment history", "Documents", "Warranty", "Dispose"),
            page("Asset actions", "New asset", "Edit", "Assign", "Return", "Pair / unpair", "Bulk receive", "Lookup by tag / QR", "Print label"),
            page("Verification campaigns", "Create", "Start", "Record observations", "Reconcile lines", "Close", "Cancel"),
            page("Employee self-service assets", "Acknowledge receipt", "Report damage"),
        ]),
        T("Reports", key="A_REPORTS", kids=[
            page("Reports hub", "Search reports", "Favourites", "Recently used"),
            page("Payroll reports", "Posted payroll (monthly)", "Employee payroll history", "NIS detail", "Payment exceptions",
                 "Pay run approval log", "Payslip delivery", "Prior-employment exceptions", "Readiness export",
                 "Statutory remittance", "Remittance kit", "Year-end summaries"),
            page("People reports", "Headcount", "Starters and leavers", "Contract type mix", "Contract expiry",
                 "Leave balances", "Leave register", "Missing documents"),
            page("Asset reports", "Register", "Unassigned", "Outstanding returns", "Warranty"),
            page("Report features", "Print views", "CSV and styled XLSX export", "Charts on report pages"),
        ]),
        T("Employee self-service (My Profile)", key="A_ME", kids=[
            page("My profile", "Overview", "Edit requests", "Team (managers)"),
            page("My leave", "Balances", "Request leave", "My requests"),
            page("My pay", "Payslips list", "Payslip view/print", "Gratuity"),
            page("My documents", "Letters and acknowledgements", "Responses", "Qualifications"),
            page("My contracts, assets, appraisals, job description", "Contracts", "Assets", "Appraisals", "Job description print"),
        ]),
        T("Settings and administration", key="A_SETTINGS", kids=[
            page("Settings hub", "Section cards", "Search settings"),
            page("Company", "Company profile (name, colour, time zone, currency)", "Reference numbers", "Domain settings", "Allowance categories"),
            page("Users and roles", "Users list", "User detail and edit", "Assign/revoke roles", "Email reset link",
                 "Admin password reset", "Sign out everywhere", "Roles list", "Create/edit/duplicate/delete role"),
            page("System", "Audit log and print", "System email and SMTP setup/test", "Email queue processing",
                 "Feature controls", "Demo data reset (guarded)"),
        ]),
        T("Notifications and account", key="A_ACCOUNT", kids=[
            page("Notifications", "Bell dropdown", "Inbox with filters", "Read/unread/dismiss/clear"),
            page("Sign-in and account", "Sign in", "Forgot password", "Set password (invite)", "Change password", "Privacy notice"),
        ]),
        T("Consistency audit: breadcrumbs, in-page nav and spacing on every page", 3, key="A_AUDIT"),
        M("Milestone: overhaul complete", key="M_A"),
    ]),
    # ------------------------------------------------------------------
    T("Phase 5 – New features (Track B)", key="P5", pred=["M_KIT"], kids=[
        page("HR inbox (cases)", "Data model and permissions", "Employee raises a request/question", "Categories and routing",
             "Assign owner", "Statuses and due dates", "Threaded replies", "Attachments", "Internal notes",
             "Privacy rules (sensitive cases)", "Email and in-app notifications", "Dashboard widget", "Case reports", d=1),
        page("Announcements", "Create and schedule", "Audiences (all, department, role)", "Pin", "Read receipts",
             "Dashboard panel", "Email digest", d=1),
        page("Comments on records", "Comments on leave, documents and pay queries", "@mentions", "Notifications", d=1),
        page("Staff direct messages (optional, feature flag)", "1:1 and group threads", "Retention policy",
             "Admin export for investigations", "Mute and block", d=1),
        page("Self-service change requests", "Personal details", "Emergency contacts",
             "Bank details with second approver", "Email confirmation to employee", "Audit trail", d=1),
        page("Team calendar", "Leave, holidays, probation, contract ends, birthdays", "Filters", "iCal export", d=1),
        page("Onboarding and offboarding v2", "Templates", "Tasks for HR, IT and manager", "Due dates and reminders",
             "New-hire portal", "Equipment requests", d=1),
        page("Employee timeline", "Hire, moves, contracts, leave, appraisals on one history", d=1),
        page("Surveys and eNPS", "Builder", "Anonymous responses", "Results by department", d=1),
        page("Goals and review cycles", "Goals", "Check-ins", "Review cycles", "Calibration view", d=1),
        page("People analytics", "Turnover", "Headcount trend", "Leave usage", "Payroll cost", "Simple report builder", d=1),
        page("E-signature for contracts and letters", "Sign in app", "Signature audit certificate", d=1),
        page("Mobile app (PWA)", "Installable app", "Push notifications", "Offline payslip view", d=1),
        page("Birthdays and work anniversaries", "Dashboard widget", "Opt-out", d=0.5),
        M("Milestone: new features complete", key="M_B"),
    ]),
    # ------------------------------------------------------------------
    T("Phase 6 – Compliance, platform and quality (Track C)", key="P6", pred=["M_P0"], kids=[
        page("Trinidad & Tobago compliance", "Load NIS 2027 earnings classes (effective 1 Jan 2027)",
             "Verify first 2027 pay run NIS", "NIS monthly return pack", "BIR TD4 year-end certificates",
             "PAYE annual return support", "Health surcharge 2027 review", "Payroll calendar and cut-off reminders", d=1),
        page("Bank payments", "Confirm FCB transaction code 22 (chequing)", "First live FCB upload and result",
             "Other bank formats if needed (Republic, Scotia, RBC)", d=1),
        page("Security", "Two-factor sign-in (TOTP) for admin and payroll", "Check SMTP password encryption key",
             "Idle session timeout for payroll roles", "Alerts on bank detail changes", "Store keys in a password manager", d=1),
        page("Quality and operations", "Error tracking and structured logs", "End-to-end tests: leave flow",
             "End-to-end tests: pay run flow", "End-to-end tests: onboarding", "Pagination for large reports",
             "Split largest components", "Clear remaining lint warnings", "Performance budget and monitoring",
             "Restore drill from backup", d=1),
        M("Milestone: compliance and platform complete", key="M_C"),
    ]),
    # ------------------------------------------------------------------
    T("Phase 7 – Testing, training and go-live", key="P7", pred=["M_A", "M_B", "M_C"], kids=[
        T("UAT plan and test scripts", 1),
        T("UAT: HR team", 2),
        T("UAT: payroll (parallel run against previous month)", 3),
        T("UAT: managers and employees (self-service)", 2),
        T("Fix UAT defects", 4),
        T("User guides and short videos", 2),
        T("Training sessions", 2),
        T("Production deployment and data checks", 1),
        M("Milestone: go-live", key="M_LIVE"),
        T("Hypercare (two weeks)", 10),
        T("Post-launch review and next roadmap", 1),
        M("Milestone: programme closed", key="M_END"),
    ]),
    # ------------------------------------------------------------------
    # Added at the end so existing task UIDs stay stable for MS Project.
    T("Additions agreed during delivery", key="ADD", seq=False, kids=[
        T("Production HTTPS at https://10.1.1.40 (edge proxy, office CA)", 1),
        T("Host build safety (shared build lock, 8 GiB gate, capped builder, hook)", 1),
        T("Role catalogue clean-up (22 → 13 active roles)", 0.5),
        T("Record pages round 4: every fact once, calm cards", 3),
        T("Delete and withdraw (announcements, help-desk requests, messages)", 1),
        T("Live chat updates and per-item sidebar counts", 1),
        T("Unified Messages window (DMs + requests + desk queue)", 3),
        T("Board members as payroll-only payees", 2),
        T("Edge proxy keep-alive fix (connection drops under live polling)", 0.5),
    ]),
]
