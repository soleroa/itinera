# Features

- **Describe the trip in words** (optional, needs an Anthropic key): "a week in Italy in May for two,
  around 4000 dollars, flying from Buenos Aires" fills the form in. A Claude model only *reads* the
  sentence; what it returns is validated in code, shown in the form for the traveler to review, and
  the search, prices, budget and itinerary are computed exactly as before. Without a key the box
  is simply not shown.

- **Chat** (optional, needs a Groq key): "the cheapest city in Europe in March, from Buenos Aires".
  The assistant asks what is missing and searches flights: one destination on exact dates, or a
  comparison of 14 European cities (or any list of up to 15), trying more dates for the three
  cheapest. It proposes rather than interrogates: what you leave out (origin, travelers, length) is
  assumed and said. With a budget, the cities with the cheapest flights also get a hotel and are
  ordered by the total. Asking for a kind of trip (beach, snow, nature, city) compares
  only places that are in season that month. Asking for a stay that was not shown (a hotel by
  name, a neighborhood, a hostel) searches it for the dates of the trip: if no property carries
  the name, the chat says so and shows the closest results as such (at most 3 hotel searches per
  message, since SerpApi is the scarcest quota). Results are tables built by code, and **Plan this trip** carries one into the
  form to plan the days, which the chat does not do yet.
- **Pick what you need**: the full trip (flight, stay and the days), **only flights** or
  **only stays**. Flights-only needs no hotel searches and stays-only needs no origin; the
  days are planned only for the full trip. The budget is checked against what you asked for.

- Builds a **day-by-day itinerary**: places are suggested from Google Places'
  top-rated attractions for the destination (or typed by you). Suggestions are filtered
  in code: no agencies or stations, rating of 4.0+ with at least 50 reviews, and no repeats
  of the same spot. They are grouped by proximity
  into days, and ordered starting from your hotel. Each leg shows how to get there by
  public transport (Google Routes), falling back to walking or driving when there is
  no transit data. A place far from the rest is accepted but flagged with a warning.
- **Recommendations by interest**: not sure where to go? The places step starts you off with
  the top-rated ones and offers more, which you add with a click. Pick an interest (beaches,
  museums, history, nature, food, nightlife) to get Google Places' best of that kind for the city.
- The destination and origin fields are search boxes with suggestions from Google Places,
  like a flight search. Typing a country (e.g. "Italia") is accepted, but since flights and
  daily routes need a city, it offers its main cities (Rome, Florence...) to add, from a
  fixed list (about 30 countries; for any other, search the cities yourself).
- **Multi-city trips** (up to 4 cities, e.g. Rome → Florence → Venice): pick a country and
  it suggests its main cities, or search any city. You set the nights in each one (split
  evenly by default). Flights go **into the first city and out of the last** (priced as two
  one-way searches), each city gets its own stay, and the way between cities (train/bus,
  else driving) comes from Google Routes. Transfers are shown but **not** in the budget.
- Offers up to 8 flights and 8 stays per city to mix and match, with one recommended in
  each list, computed in code (best quality for the price within your budget).
- Shows the options even when over budget, and saves every trip in a **My trips** panel.
  Trips live in your browser and, when the server has a PostgreSQL database, are also stored
  there: a **Share link** button gives a read-only link anyone can open (see
  [Sharing trips](#sharing-trips)).
- Searches round-trip flights (Google Flights) and accommodation (Google Hotels,
  via SerpApi) with real prices.
- Verifies in code that flight + accommodation fit your USD budget, and offers up to
  three combinations: **cheapest**, **balanced** (best quality-to-price ratio) and
  **best** (highest quality within the budget).
- If the budget falls short: reports the shortfall and tries alternatives (one or
  two fewer nights, or traveling one week later), capped at 3 extra searches. With several
  cities only "one week later" is tried, since each attempt needs one stay search per city.
- Always states that the budget covers **flight and accommodation only**: food,
  tickets and local transport are not included.

### Sharing trips

With `DATABASE_URL` set, every saved trip is mirrored in PostgreSQL. There are no accounts yet, so
two secrets stand in for them: the trip's **id** (an unguessable UUID, the share link
`/?t=<id>`) lets anyone *view* it read-only, and a random **edit key** (kept in the owner's
browser, only its hash is stored) is needed to change or delete it. Whoever opens a link can
"Save to My trips" to keep their own copy. Without a database nothing changes: trips stay in
the browser and the Share button simply does not appear.
