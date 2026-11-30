# Design system

The editor uses the charcoal surfaces and platform accents of YamaFlash and YotaFlash. The landing page pairs the file entry point with a live preview of the built-in demo. The scope statement beside **Open BIN file** explains the handoff between editing a calibration and flashing it.

| Token | Light | Dark |
| --- | --- | --- |
| Background | `#f0f2f6` | `oklch(14.5% .011 258)` |
| Panel | White | `oklch(21.5% .013 258)` |
| Control | `#f5f7fa` | `oklch(18% .012 258)` |
| Body text | `#1c2738` | `oklch(92% .008 258)` |
| Secondary text | `#536174` | `#a6b2c5` |
| Primary action | Yamaha blue `oklch(56% .18 255)` or Toyota red `oklch(56% .205 25)` | Same platform hues |
| Changed cells | Amber corner mark | Amber corner mark |
| Selection | Double inset ring | Double inset ring |

The system theme follows the device. Preferences can override appearance, platform accent and heat scale independently. Flash spectrum is the default. It, Viridis and Blue use 256 color steps and choose black or white numerals by relative luminance. YotaFlash classic uses the original translucent blue-to-red cells, theme-colored numerals and a separately shaded 3D surface. Compare uses blue for decreases and amber for increases and shows the signed numerical difference.

The editor uses YotaFlash’s system sans-serif stack for labels and its system monospace stack for data. Map titles use 14 px type. Grid values and breakpoints are right-aligned with tabular figures and 16 px leading in 26 px rows. The toolbar uses 12–14 px labels and the grid uses 12 px numbers. Maps, Constants, Hex and Diffs fill the workspace edge to edge, with square corners and thin dividers. The Hex jump controls and legend have their own inset. The floating plot has rounded corners until it expands to fill the table. Dialogs carry a short shadow. Focus outlines and the numeric delta remain visible independently of the heat palette. Motion follows reduced-motion preferences.

The plot starts in the bottom-right corner. Its corner picker moves the preview or its minimized bar to any of the four corners. The top corners sit below the editing controls. The editor remembers the corner when switching maps and tabs. Its expand button grows it to the table’s bounds while keeping the map browser and family selectors available. **Back to table** or Escape restores the current selection and scroll position. The minus button minimizes either the preview or the expanded plot. Select **Map plot** to restore the preview. Short curves and scalars open with the preview minimized. The transition follows the device’s reduced-motion preference.

At 390 px the map browser opens above the grid. At wider sizes the browser and map pane share their bottom edge, with a resizable divider between them. The modify controls sit above the scrollable grid. Saving shows edited items, byte counts and changed ranges. A family copy previews each source and destination and commits as one undo step.

The review gallery uses only the generated demo and covers landing, map, expanded plot, constants, family copy, diffs, hex and save at 390, 1024 and 1600 px in both themes. [Screenshots](screenshots/)
