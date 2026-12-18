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
- **Airports:** the chosen place is located on Google Places and every commercial airport within
  100 km is searched (`backend/src/tools/airport-resolver.ts`); getting from that airport to the city
  is not in the budget. The airport list is a snapshot of OurAirports, with city names from GeoNames
  (CC BY 4.0), rebuilt with `backend/scripts/build-airports.py`. Argentine city names typed without a
  country mean the Argentine one. Without a Google Maps key, hand-written tables and fli-js's airport
  search are used instead, which confuses namesakes.
- **"Anywhere in <country>"** compares up to six cities, the most populous among the international
  airports Google lists for that country, so a big one can be missing (China may not include Beijing).
- **Chat.** "Cheapest" means cheapest among what was searched: 14 cities on one mid-month date plus
  three more dates for the best three. Hotels are only searched for the four cheapest flights, so a
  city with a dear flight and cheap hotels can be missed. Only fixed-date Argentine holidays are known.
  Kinds of trip and their seasons come from a hand-written list of about 40 places.
  A comparison takes about a minute, and Groq's rate limits can cut a long conversation short. The
  conversation is lost on reload.
- **Far-off dates:** many months ahead Google Flights often has no fares from smaller airports, so
  fewer cities get compared or a multi-city trip cannot fly back from its last city.
