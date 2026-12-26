// FOR TESTING ONLY. Take this file, and the "Reset to itinerary" button in Planner.tsx that reads
// it, out again before the planner goes out.
//
// The Korea trip as it is planned: after trying things in the grids, the button puts the parks, the
// rest days and the nights of each hotel back where they are here. Parks and hotels are found by name.

/** The nights of each place we sleep: from the day we come to the day we leave. */
export const TEST_STAYS: Record<string, { from: string; to: string }> = {
  "Airbnb (MINA)": { from: "2027-03-16", to: "2027-03-24" },
  "Sono Calm Gyeongju": { from: "2027-03-24", to: "2027-03-25" },
  "The K Hotel Gyeongju": { from: "2027-03-25", to: "2027-03-27" },
  "Hotel Lenith Seomyeon": { from: "2027-03-27", to: "2027-03-31" },
  "Western Coop Residence Dongdaemun": { from: "2027-03-31", to: "2027-04-05" },
};

export const TEST_DAYS: Record<string, string[] | "rest"> = {
  "2027-03-17": "rest",
  "2027-03-18": ["Lotte World Seoul"],
  "2027-03-19": ["Legoland Korea"],
  "2027-03-20": "rest",
  "2027-03-21": "rest",
  "2027-03-22": ["Seoulland"],
  "2027-03-23": ["Everland"],
  "2027-03-24": "rest",
  "2027-03-25": ["Gyeongju World"],
  "2027-03-26": ["Gyeongju World"],
  "2027-03-27": "rest",
  "2027-03-28": ["Robot Land"],
  "2027-03-29": ["Lotte World Busan"],
  "2027-03-30": ["E-World"],
  "2027-03-31": "rest",
  "2027-04-01": ["Everland"],
  "2027-04-02": ["Lotte World Seoul"],
  "2027-04-03": "rest",
  "2027-04-04": "rest",
};
