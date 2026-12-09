# Repair workspace

Mode Operate. Product and workflows follow PRODUCT.md. The user asked for a themed UI/UX redesign and then asked to continue. The working theme is the warranty and device-repair centre from the original project brief. Exact palette and visual treatment are delegated implementation choices.

## Direction contract

THESIS. Device identity and next repair action lead each work screen. Reception, technician and customer views connect through a visible repair journey.

OWN-WORLD. Navy service rail, cool white work surfaces, blue actions, amber waiting states and consistent Lucide icons. Existing Inter typography serves forms and data. Border-led surfaces use 12px radii.

STORY. Reception identifies a device and opens a ticket. Technicians find assigned work and record repairs. Customers read and decide on quotes, then follow completion.

FIRST VIEWPORT. Left navigation and account, a compact header, repair-list heading and actionable status summaries above a searchable work queue. Device name, serial, customer and status lead the table. Phone rows become full-width ticket records with visible status and an opening action.

FORM. Candidate 5, industrial quality-inspection records. seed:201e663471ed3771. Seven grounded candidates covered wayfinding, handover records, manuals, after-sales packaging, quality inspection, appointment systems and parts-distribution records. The signature interaction is selecting status summaries to filter the work queue. Detail pages show a journey from actual history. Standard navigation and controls support every role.

FINISH. unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Customer-records extension

The customer directory and profile extend the existing Operate workspace without changing the visual world. Reception and administrators find a person by contact details or device identity, maintain the saved records, inspect repair history and start repeat intake. The directory uses a searchable paginated table. Profiles place contact details beside devices and history on desktop and stack them on mobile. All counts come from API records. Editing is inline and errors retain entered values. Existing DESIGN.md tokens and components remain the authority; no system rewrite is requested. Functional scope and deferred work are recorded in docs/nang-cap-nghiep-vu.md.

## Authentication layout revision

The user supplied a split illustration/form reference and explicitly requested a layout change while keeping the current colours. Authentication now uses a centred white shell on the existing light canvas, a repair-technician illustration on the left and the form on the right. Brand and login/registration switching sit at the top of the form region; public ticket tracking sits below the form. Mobile places the form first and the illustration after it. The navy, blue, Inter, input styling and existing authentication API are preserved. This is an authentication composition change, not a new visual world or a redesign of the operational workspace. Raster provenance and the exact generation prompt are in docs/auth-illustration.md and embedded in the PNG. Rendered evidence covers login and registration on desktop/mobile; functional checks also cover 320px and 768px widths.

## P0 ticket operations

Ticket detail inherits the incumbent visual system. Assignment now includes a required handover reason when changing technicians and a separate audit timeline of old/new technicians, actor and reason. Permitted actions come from the ticket API. Cancellation remains a deliberate expandable action; pending handover/cancellation gets visible status copy, hides competing forms and polls until completion. Historical quotes retain their amount with an explicit cancelled label. Desktop and mobile captures cover reassignment and cancellation in the isolated P0 test project. No theme or design-token change is requested.
