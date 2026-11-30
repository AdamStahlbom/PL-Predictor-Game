export interface Team {
  id: number;
  name: string;
  logo_url: string;
  aliases?: string[];
}

export const PREMIER_LEAGUE_TEAMS: Team[] = [
  {
    id: 1,
    name: "Arsenal",
    logo_url:
      "https://resources.premierleague.com/premierleague/badges/70/t3.png",
  },
  {
    id: 2,
    name: "Aston Villa",
    logo_url:
      "https://resources.premierleague.com/premierleague/badges/70/t7.png",
  },
  {
    id: 3,
    name: "Bournemouth",
    logo_url:
      "https://resources.premierleague.com/premierleague/badges/70/t91.png",
  },
  {
    id: 4,
    name: "Brentford",
    logo_url:
      "https://resources.premierleague.com/premierleague/badges/70/t94.png",
  },
  {
    id: 5,
    name: "Brighton & Hove Albion",
    logo_url:
      "https://resources.premierleague.com/premierleague/badges/70/t36.png",
    aliases: ["Brighton Hove", "Brighton"],
  },
  {
    id: 6,
    name: "Chelsea",
    logo_url:
      "https://resources.premierleague.com/premierleague/badges/70/t8.png",
  },
  {
    id: 7,
    name: "Coventry City",
    logo_url:
      "https://images.fotmob.com/image_resources/logo/teamlogo/8669.png",
    aliases: ["Coventry"],
  },
  {
    id: 8,
    name: "Crystal Palace",
    logo_url:
      "https://images.fotmob.com/image_resources/logo/teamlogo/9826.png",
  },
  {
    id: 9,
    name: "Everton",
    logo_url:
      "https://resources.premierleague.com/premierleague/badges/70/t11.png",
  },
  {
    id: 10,
    name: "Fulham",
    logo_url:
      "https://resources.premierleague.com/premierleague/badges/70/t54.png",
  },
  {
    id: 11,
    name: "Hull City",
    logo_url:
      "https://resources.premierleague.com/premierleague/badges/70/t88.png",
    aliases: ["Hull"],
  },
  {
    id: 12,
    name: "Ipswich Town",
    logo_url:
      "https://resources.premierleague.com/premierleague/badges/70/t40.png",
    aliases: ["Ipswich"],
  },
  {
    id: 13,
    name: "Leeds United",
    logo_url:
      "https://resources.premierleague.com/premierleague/badges/70/t2.png",
    aliases: ["Leeds"],
  },
  {
    id: 14,
    name: "Liverpool",
    logo_url:
      "https://resources.premierleague.com/premierleague/badges/70/t14.png",
  },
  {
    id: 15,
    name: "Manchester City",
    logo_url:
      "https://resources.premierleague.com/premierleague/badges/70/t43.png",
    aliases: ["Man City"],
  },
  {
    id: 16,
    name: "Manchester United",
    logo_url:
      "https://resources.premierleague.com/premierleague/badges/70/t1.png",
    aliases: ["Man United", "Man Utd"],
  },
  {
    id: 17,
    name: "Newcastle United",
    logo_url:
      "https://resources.premierleague.com/premierleague/badges/70/t4.png",
    aliases: ["Newcastle"],
  },
  {
    id: 18,
    name: "Nottingham Forest",
    logo_url:
      "https://resources.premierleague.com/premierleague/badges/70/t17.png",
    aliases: ["Nottingham", "Nott'm Forest"],
  },
  {
    id: 19,
    name: "Sunderland",
    logo_url:
      "https://images.fotmob.com/image_resources/logo/teamlogo/8472.png",
  },
  {
    id: 20,
    name: "Tottenham Hotspur",
    logo_url:
      "https://resources.premierleague.com/premierleague/badges/70/t6.png",
    aliases: ["Tottenham", "Spurs"],
  },
];

export function normalizeTeamName(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b(fc|afc|and)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const TEAM_BY_NORMALIZED_NAME = new Map<string, Team>();
for (const team of PREMIER_LEAGUE_TEAMS) {
  TEAM_BY_NORMALIZED_NAME.set(normalizeTeamName(team.name), team);
  for (const alias of team.aliases ?? []) {
    TEAM_BY_NORMALIZED_NAME.set(normalizeTeamName(alias), team);
  }
}

export function findLocalTeamForApiTeam(apiTeam: {
  name?: string | null;
  shortName?: string | null;
}): Team | undefined {
  const candidates = [apiTeam.name, apiTeam.shortName].filter(
    (v): v is string => Boolean(v && v.trim()),
  );

  for (const candidate of candidates) {
    const match = TEAM_BY_NORMALIZED_NAME.get(normalizeTeamName(candidate));
    if (match) return match;
  }

  return undefined;
}
