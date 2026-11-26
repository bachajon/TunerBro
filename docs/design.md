# Design system

The workbench puts the image name, address mapping and checksum state in view while the table occupies the largest pane. The empty state pairs the two ways to begin with a synthetic surface illustrating the data the editor opens.

| Token | Light | Dark |
| --- | --- | --- |
| Canvas | cool grey #edf0f2 | near-black navy #10171d |
| Panel | #ffffff | #19232a |
| Primary text | #182a35 | #e7edf0 |
| Secondary text | #506372 | #a9b8c1 |
| Accent | petrol #006e69 | mint #86dbbc |
| Selection | bright outline with inset ring | bright outline with inset ring |
| Font | self-hosted Inter | self-hosted Inter |
| Numbers | self-hosted IBM Plex Mono, tabular | same |

Use a 4 px spacing grid, 6–14 px corner radii, and borders between work areas. Primary actions are filled. Secondary commands have quiet backgrounds. Use 12–14 px for units and toolbar controls, 16 px for body copy and 22–52 px for section and landing titles. Dialogs use a short shadow and keep keyboard focus inside. The default heat scale samples viridis, with a second sequential palette for preference and a diverging scale for comparisons. Text contrast follows relative luminance.

At 390 px the map browser opens as a drawer, the grid scrolls within its panel and the plot follows it. At 768 px a compact toolbar wraps above the grid. At 1280 px the map list, table and plot sit beside each other. At 1920 px the grid expands to leave larger hit targets. Keyboard focus uses a visible outline. Motion stays under 200 ms and respects reduced-motion preferences.

Components include file controls, checksum indicator, map tree, family selectors, ARIA grid, canvas plot, hex inspector, change summary and confirmation dialog. Numeric actions update one history entry. The most consequential bulk action shows every source and destination before editing.
