import type { LaneStat } from "@/lib/odds";

/** Duo versus duo, one table per rank band, same window as dataWindow, at least 30 lane matchups. Streets are pooled. Solo lanes are excluded by the source table. */
export const laneMatchupsByRank: Record<string, LaneStat[]> = {
  "all": [

  ],
  "initiate": [

  ],
  "seeker": [

  ],
  "acolyte": [

  ],
  "sentinel": [

  ],
  "mystic": [

  ],
  "ritualist": [

  ],
  "emissary": [

  ],
  "oracle": [

  ],
  "phantom": [

  ],
  "ascendant": [

  ],
  "eternus": [

  ]
};

export const laneMatchups: LaneStat[] = laneMatchupsByRank.all ?? [];
