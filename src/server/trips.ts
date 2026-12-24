export const TRIP_TIMELINE = [
  { tripNumber: 1, tripTitle: "Central Mexico", tripDesc: "Trip to Central Mexico" },
  {
    tripNumber: 2,
    tripTitle: "Spain and Andalusia",
    tripDesc: "Trip to Spain and Andalusia",
  },
  { tripNumber: 3, tripTitle: "Mexico 2", tripDesc: "Trip to Mexico again" },
  {
    tripNumber: 4,
    tripTitle: "Buenos Aires",
    tripDesc: "Trip to Buenos Aires",
  },
  {
    tripNumber: 5,
    tripTitle: "Turkey Greece Italy",
    tripDesc: "Trip to Turkey, Greece and Italy",
  },
  {
    tripNumber: 6,
    tripTitle: "Colombia Panama Guatemala",
    tripDesc: "Trip to Colombia, Panama and Guatemala",
  },
] as const;

export function returnTitle(tripNumber: number): string {
  for (const trip of TRIP_TIMELINE) {
    if (trip.tripNumber === tripNumber) return trip.tripTitle;
  }
  return "No title available";
}
