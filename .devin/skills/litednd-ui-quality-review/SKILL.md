---
name: litednd-ui-quality-review
description: "Use whenever changing LiteDnD UI layout, spacing, controls, forms, or visual styling. Requires rendered screenshot inspection and proportionality checks before shipping."
---

# LiteDnD UI quality review

Do not consider a LiteDnD UI change complete from code inspection alone. Before opening, updating, or closing/merging a UI PR, inspect the actual rendered UI at desktop width and a narrow mobile width, and fix obvious visual flaws yourself before asking the user to review. A feature that works but looks inconsistent, crowded, cramped, oversized, or one-off is not ready to close.

Check at minimum:

- **Proportionality:** size inputs and controls for their expected content. Short numeric fields such as age must be compact; measurement inputs should reserve only the space their unit variants need; do not stretch minor fields across large fractions of a card.
- **Visual hierarchy:** primary writing areas and actions may be large; secondary metadata, physical properties, selectors, and utility controls must stay visually subordinate.
- **Alignment and spacing:** labels align with their controls, related fields share consistent heights and gaps, controls do not crowd or drift outside their card, and empty space looks intentional rather than accidental.
- **Responsive behavior:** verify no horizontal overflow, clipped controls, unreadably narrow inputs, or awkward one-field rows at narrow widths. Measurement controls must remain usable in both metric and imperial modes. On the Ubuntu test VM, Chrome may refuse to resize below roughly 500 CSS px even when the window manager requests a narrower window. For true phone-width checks around 390–400 CSS px, use temporary browser zoom or CDP device metrics, then reset zoom/emulation before final desktop screenshots. Always verify with `innerWidth`/`scrollWidth` rather than trusting the requested window geometry.
- **States:** inspect empty, filled, disabled/busy, and warning/error states when they are affected. Verify both compact and expanded variants of any control you changed.
- **Control semantics:** choose the control type that matches the setting. Binary feature toggles should use polished switch controls rather than raw browser checkboxes; segmented choices, sliders, menus, and buttons should match their established app counterparts instead of falling back to default browser styling.
- **Final consistency polish:** before closing or merging, compare changed controls with the app's established patterns — especially the in-game composer, buttons, dialogs, media controls, and form shells. Reuse the established visual treatment where possible; remove one-off borders, oversized buttons, cramped icon rows, awkward empty areas, and mismatched spacing even when the control is technically functional.
- **Console cleanliness:** check the browser console for new errors after interacting with the changed UI.

When measurements or screenshots disagree with expectations, use browser layout measurements (`getBoundingClientRect`, `scrollWidth`, `clientWidth`) instead of guessing. Capture the inspected screenshots and include the strongest relevant evidence in the PR or final report.

## Phone-width verification on the test VM

Chrome on the Ubuntu test VM may refuse to resize below roughly 500 CSS px even when wmctrl requests a narrower window. For true phone-width checks around 390-400 CSS px, use temporary browser zoom or CDP device metrics emulation, then reset zoom/emulation before final desktop screenshots. Always verify with innerWidth/scrollWidth rather than trusting the requested window geometry.

## Transcript scrolling in captures

LiteDnD's transcript scrolls inside `main.story-thread`, not the window. When using CDP or screenshots, scroll that container (or `scrollIntoView()` the target control) before capturing; `window.scrollBy` and element viewport coordinates can otherwise leave the target outside the captured frame.
