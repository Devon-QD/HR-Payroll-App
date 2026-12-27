# Governance: administration guide

Everything is under **Governance**. It decides who signs for whom. It never changes anyone's pay, duties or access to records.

## Who can use it

| Permission | Allows |
|---|---|
| `governance.view` | Read relationships, approval paths on the chart, authorities and workflows |
| `governance.manage` | Change relationships, request types and the approval policy; write workflow drafts |
| `governance.authority.manage` | Give and end signing authorities, groups and temporary cover |
| `governance.workflow.publish` | Publish workflows, choose who uses them, and switch leave to this process |
| `people.manage` (existing) | Change positions, reporting lines and extra positions |

Only the **System Administrator** role has the four governance permissions after installation. Give them to other roles by hand. Being a manager gives none of them, and gives no access to personal records.

Officers without any of these can still open **Authority**. They see only their own cover and the cover they may arrange for people below them.

## The pages

The structure has one page, **People → Organisation**, with six tabs:

- **Chart**: people, positions or departments. With governance access it also shows each kind of relationship, who can sign now. **As on** shows another day: reporting lines as they were, or as agreed changes will make them. Click a person for their details and approval path, or a position to open it. Choosing a new manager opens a review of every approval route that would change. Nothing saves before that review, and a circle is refused. A large chart opens on the person most people sit under; **Fit** shows all of it. Print and download are behind the arrow.
- **Departments and positions**: add and edit both, and job classifications. Open a position to assign people and to set its manager, job description, classification, location and extra holders. Several positions may share a title; each needs its own code (AO-001, AO-002). A position that a rule, authority, group, workflow or signature uses cannot be deleted. Deactivate it instead.
- **Assignments**: every position, who holds it, who they report to and since when, with acting, vacant and planned changes marked. Filter by department, manager or what is missing. People who work here without a position are listed too. With `people.manage`, tick several positions and choose one manager. That goes into a draft, never straight into effect.
- **Route check** (needs `governance.view`): who would sign a request, and why, for one person, a department or everyone, on any day. See below.
- **Changes** (needs `people.manage`): prepare changes to several positions together, see the effect and choose the first day. See below.
- **Needs attention**: missing managers, empty positions, reporting circles, clashing rules and people without a backup approver.

Anyone with the staff directory can open it. They see who reports to whom, and nothing about signing, sign-ins or cover. Board members are not shown. A change here checks waiting requests again at once.

The **Governance** pages:

- **People and access**: position, account, roles and signing power side by side. They are separate things.
- **Relationships**: who answers for each person, for each kind of request. "Inherited" comes from a broader rule. "Set an exception" is for one person. "Reset to inherited" ends the exception and keeps it in history.
- **Authority**: temporary cover, signing authorities, groups.
- **Workflow Studio**: the stages of each workflow, its versions and a simulator. "Published" means ready but not in use, because leave has not been switched over; "Live" means requests follow it.
- **Approval policy**: what happens when someone is away, and the switch.

## Editing and deleting a workflow

In **Workflow Studio**, use the three dots on a workflow's card, or beside **Publish** when it is open.

- **Edit stages**: change the stages, **Save draft**, then **Publish**. Open requests keep the version they started with.
- **Edit details**: its name and description. This applies at once and needs no publishing.
- **Delete**: it leaves every list and its rules end. Requests that used those rules follow the next rule that fits: without a sick leave workflow, sick leave follows the one for all leave. Open requests finish as they started, and past requests keep their record.

Once leave runs on these workflows, a workflow cannot be deleted while someone would be left without one. Give those people another workflow first, on that workflow's **Rules** tab.

Deleting needs `governance.workflow.publish`. Someone with only `governance.manage` can delete a draft that was never published or given to a request.

## Which rule wins

1. A **mandatory** rule. Between two, the broader one.
2. The closest kind of request: vacation leave, then all leave, then everyday reporting.
3. The closest scope: person, position, classification, department (nearest first), location, organisation.

Two equally strong rules that disagree are a conflict. The system picks neither and says so; end one.

## Leave

| Event | What happens |
|---|---|
| Telling the office about an absence | Off until a workflow is set for "Absence notices". See below |
| Application | The workflow for that leave type |
| New dates, longer or shorter | Always needs agreement. Uses the workflow for "Leave changes and extensions" if there is one, otherwise the one for that leave type. The approved dates stay until then |
| Cancelling approved leave | Immediate, as before, unless a workflow is set for "Cancelling approved leave" |
| Return to duty | One confirmation, as before, unless a workflow is set for "Return to duty" |

Once leave has started, only its last day can change. Days are worked out when the change is asked for, and exactly those are applied. Changing dates does not correct a pay run that is already closed; check with payroll when the leave falls in a paid period.

The employee is always told of the result. That notice is not a stage and cannot be removed.

### Absence notices

"I am absent today", sent before or without a leave application. It uses no leave days and does not replace applying for leave.

To start using them: in **Workflow Studio**, make and publish a workflow (one stage that acknowledges is enough), then set it as the workflow for **Absence notices**. They also need leave to be switched to this process. Until both are done nobody sees the option. The officer is the one for "Absence notices" on the Relationships page, or the person's usual leave officer if none is set.

- Employees: **My Profile, Leave, Report an absence**. The first day can be up to 14 days ago or 14 days ahead; the last day may be left open.
- For someone who phoned in or has no account: **Leave approvals, Absence notices, Report for someone**. HR can report for anyone, a supervisor for people who report to them directly.
- Officers find them on Home, To do and Leave approvals. **Apply for leave** on the notice opens the leave form with the dates filled in.

The reason and note show only to the employee, the person who sent it, the officers on the route and leave managers. They are left out of notifications and emails. An absence notice does not mark anyone as away on Who's Out, and an officer who sends one still receives requests, until their leave itself is recorded.

## Temporary signing cover

Cover passes on **signing only**: chosen actions, chosen kinds of request, chosen dates. The person covering signs in their own name, and the record names the officer they signed for and the reference (TAC-2026-0001).

1. An officer's leave raises a request for cover by itself.
2. Open **Authority**, then **Arrange cover**. The form starts with what the officer really signs.
3. Choose who signs for them. Suggestions are only suggestions; nothing is granted until you press **Give signing authority**.

Cover never exceeds the officer's own authority, cannot be passed on unless you allow it, and ends on its last day. If the leave is extended, the gap is reported; cover is not stretched.

## Checking a route

Choose who asks, what for, and the day it is sent in. The answer lists each stage and who signs it, with:

- the rule that chose the workflow
- who acts or covers for someone else, and under which authority
- who was passed over, and the reason, such as being away or having another part in the request
- who gets it next if nobody answers in time
- each condition that was checked, this request's own values, and whether it was met

For a department or everyone, people whose request would be held or has no workflow come first. Press a name for the full route. Nothing is created or sent. Only facts that a published workflow asks about are shown as choices.

## Planning reporting changes

1. Start a draft in **People → Organisation → Changes**, choose a new manager on the chart and press **Add to a draft**, or tick several positions in **Assignments**. Only the person who started a draft can change it. Others can copy it.
2. Set the first day, then press **See the effect**. It lists every leave approval route that would change. Circles, positions not in use and a second plan for the same position are refused.
3. Schedule it, or send it for approval. Nothing moves before its day. It can be cancelled until then.

To require a second person, turn on **A second person approves them** in **Approval policy**. The person who prepared a change, and anyone whose own position it moves, cannot approve it. If nobody else can, the person who prepared it may, and the record says so. While this is on, positions' reporting lines cannot be changed directly. One person's own line, set from their approval path, still can.

If a change no longer fits on its day, none of it is made. It says why, and appears in **Needs you**.

A position's panel lists who it reported to before. History starts on the day this was installed.

## Acting officers

An acting appointment puts someone in a position beside their own. It does not let them sign for that position.

1. Open **Authority**, then **Signing authorities**. Acting appointments are listed at the top, including approved ones that have not started.
2. Choose **Give signing authority**. Pick the actions, the kinds of request, who it covers and any limits, and give a reason.

They sign when the position is vacant or its holder is away. They never sign the holder's own requests. What they were given ends with the appointment, or earlier if you revoke it. Until something is given, requests go to the next officer in line. Nobody can give it to themselves.

## When nobody can sign

The request tries, in the order on the Approval policy page: the officer, whoever is acting in the position and may sign for it, their temporary cover, their standing alternate, an equivalent manager, the next superior and so on up. If nobody qualifies it is **on hold** and leave managers are told. It is never skipped. A leave manager can choose an officer by hand, with a reason.

Things to look out for:

- **The person at the top** has nobody above. A workflow that asks for "next level" holds their requests. Give them their own workflow.
- **A single leave manager** cannot sign their own leave. At least two people need `leave.manage`.

## Checking a route before anyone uses it

Workflow Studio, **Simulation**: choose the person, kind of request and date. It uses the same rules as a real request.
