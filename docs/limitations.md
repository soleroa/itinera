# Known limitations

- **Flights come from unofficial scraping.** Data from Google Flights is read
  through [fli-js](../backend/vendor/fli-js/VENDORED.md), with no API key. It can
  break if Google changes its format, and its use may not be allowed by Google's
  terms of service: this is a personal/educational project, not meant for
  commercial production use.
- **Several cities.** The way out and the way back are two one-way searches added up. The
  recommended trip uses the cheapest return; under "Pick your own flight and stay" you can
  choose any of the five cheapest returns and the total updates. Transfers between cities are shown
  but not in the budget, and are planned for a daytime departure tomorrow, so real
  schedules may differ.
- **No accounts.** Without a database, saved trips live in your browser (localStorage) and
  disappear if you clear the site's data. With one, a trip can be shared by link, but there is
  still no login: your list of trips is per browser, and whoever has a trip's link can read it
  (the edit key never leaves the owner's browser, so they cannot change it). Lose the browser's
  data and you lose the edit key, though the link keeps working.
- **Cost per search.** SerpApi limits searches per plan, and one itinerary makes
  roughly 20–25 Google Routes calls. To contain it, the backend rate-limits each IP and
  caches Places, Routes and hotel results **in memory** (lost on restart, not shared
  between instances). There are no user accounts, so limits are per IP, not per user.
- **Transit coverage.** Google has no public transport data in some cities; those
  legs fall back to walking or driving and are labelled as such.
- **Airports:** the most searched Argentine cities and the main international ones
  (`backend/src/tools/airports.ts`) are resolved by hand; anything else relies on fli-js's
  airport search, which confuses namesakes (it finds Athens, Georgia for "Athens"). The suggestions box
  therefore sends a namesake city with its country ("Córdoba, Spain"), and the airports of the
  most common namesakes (Córdoba, Athens, Venice, Valencia, Santiago, San José...) are chosen by
  that country. A namesake outside that list still goes to fli-js's search, and a plain
  "Córdoba" typed by hand means the Argentine one.
