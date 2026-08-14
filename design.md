# Design — SalaryPet

A locked visual system for this desktop utility. Every window shares these
tokens and interaction rules; window roles and existing information structure
remain unchanged.

## Genre

Atmospheric utility: dark, precise and luminous. Warm amber carries money,
cyan-green light carries live status, and decoration remains subordinate to data.

## Macrostructure family

- App popup: Instrument Panel; money is the luminous primary datum, supporting time metrics form a compact three-cell telemetry row.
- Settings: Workbench; labels and controls lead, preview is supporting evidence.
- Reward: Statement; one purpose, one QR image, no decorative chrome.

## Theme

- Warm near-black paper with a restrained gold accent.
- Green, red, blue and grey are reserved for semantic status.
- All colours and fonts come from `tokens.css`; local one-off values are forbidden.

## Typography

- Display/data: Cascadia Code or the platform monospace fallback.
- Body: Segoe UI or the platform sans-serif fallback.
- Headings stay upright; numerical values use tabular figures.

## Spacing and shape

- 4-point named spacing scale.
- 44px minimum interactive target.
- 8px inputs, 12px surfaces, pill radius only for status and toast elements.

## Motion

- Only transform and opacity animate.
- One entrance and one status pulse maximum per window.
- Reduced motion uses opacity-only transitions no longer than 150ms.

## Microinteractions

- Visible `:focus-visible` rings on every interactive element.
- Save uses explicit loading, success and error states.
- Hover treatment appears only on hover-capable pointers.
- Errors include text and ARIA state; colour is never the only signal.
