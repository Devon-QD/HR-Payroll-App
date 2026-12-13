# Workflow Studio: design reference

Taken from the mock-up the owner supplied on 13 Dec 2026 ("use inspiration from this"). Follow its layout; keep EdgeConnect's own tokens, type and navigation.

**Header.** Icon, "Workflow Studio", one line of description. Tabs: Designer, Rules, Coverage, Simulation, History.

**Toolbar (one card).** Workflow picker · Employee / assignment picker ("Maya James · AO-001") · status pill (Draft) · Validate (outline) · Publish (primary) · more menu.

**Canvas (left, about two thirds).** Dotted grid. One vertical column of stage cards joined by arrows, with a round "+" on each arrow to insert a stage.
- Card: round icon, officer or position in bold, action underneath, "Stage n" pill, three-dot menu. Selected card has a primary border and tint.
- First card "Employee submission" and last card "Employee notification" are System cards. The last is green with a lock: it cannot be moved, edited or removed.
- Live state for the chosen employee: an "On leave" pill on the officer, and a dashed connector to a dashed side card for whoever covers them, worded "Temporary signing authority only (No change to job duties)".
- Footer: "3 human stages · Final employee notification automatic"; fit, zoom out, percentage, zoom in, full screen.

**Stage panel (right, about one third).** "Stage 2 · Approval" with previous / next. Fields: Approver, Action, Fallback / Escalation shown as a readable order ("Temporary authority → Next authorised superior"). Below: "Temporary authority coverage" card with the substitute, dates, Active pill, scope and the note "Signing authority only. No change to position, duties or reporting relationships." Buttons: Edit coverage, View authority.

**How it maps to the engine.**
- Stages are stored as selectors (for example "immediate supervisor"). The officer's name on a card comes from simulating the chosen employee with the live resolver, never from the saved workflow.
- The side card and the "On leave" pill come from the same resolution trace that live requests use.
- Parallel and conditional routes branch sideways from the same column. On narrow screens the panel moves below the canvas.
