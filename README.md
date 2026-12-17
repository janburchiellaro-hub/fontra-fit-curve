# Fit Curve for Fontra

Select one or more curves and click a circle. Both handles of each curve get the
same relative length, like the Fit Curve palette in Glyphs.

- 0% is a handle sitting on its node, 100% is the point where both handles meet.
- **Min** and **Max** set the length of the first and last circle. The six in
  between are evenly spaced. 55% is the closest to a circle or ellipse.
- **−** and **+** move each selected curve to its previous or next circle.
- **Balance handles** makes the two handles equal without changing how full the
  curve is.
- Ctrl+Alt+1 to 8 (Ctrl+Option on a Mac) choose a circle from the keyboard.

A curve counts as selected if one of its handles is, or both of its nodes are.
Handle directions never change. S-shaped curves, and curves with parallel
handles, have no 100% point, so they are left alone.

## Install

**From GitHub** (works with Fontra Pak 2026.10.2)

1. Put `plugin.json`, `fit-curve.js` and `icon.svg` in the top level of a public
   GitHub repository.
2. In Fontra, choose Fontra > Plugin Manager in the menu bar, and click **+**.
3. Enter `your-github-name/your-repository`.
4. Reload the glyph editor. The new tab is at the bottom right.

**From a local folder** (needs Fontra 2026.11 or newer)

1. Put this folder, `fontra-fit-curve`, in a folder for your plugins.
2. Choose that plugins folder in Fontra Pak's preferences, and restart Fontra Pak.
3. Add the plugin as above, with the address `/plugins/fontra-fit-curve`.

Fontra stores the plugin list in the browser, per address. If Fontra opens on a
different port than usual (8001 instead of 8000), the list looks empty there.
