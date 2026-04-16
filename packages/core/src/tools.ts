import { z } from "zod";

export type OpenAiToolDefinition = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

const getCurrentTimeSchema = z.object({
  label: z.string().optional().describe("Optional label for logging"),
});

const getWeatherSchema = z.object({
  location: z.string().describe("City and region, e.g. 'Austin, TX'"),
});

const webLookupSchema = z.object({
  query: z.string().describe("Search query"),
});

const rememberFactSchema = z.object({
  fact: z.string().describe("A short durable fact to remember for this user/session"),
});

const recallFactsSchema = z.object({
  query: z.string().describe("What to search for in saved facts"),
});

const openUrlSchema = z.object({
  url: z.string().url().describe("https URL to open"),
  reason: z.string().describe("One sentence explaining why this URL is being opened"),
});

const jsonSchema = {
  get_current_time: {
    type: "object",
    properties: {
      label: { type: "string", description: "Optional label for logging" },
    },
    additionalProperties: false,
  },
  get_weather: {
    type: "object",
    properties: {
      location: { type: "string", description: "City and region, e.g. 'Austin, TX'" },
    },
    required: ["location"],
    additionalProperties: false,
  },
  web_lookup: {
    type: "object",
    properties: {
      query: { type: "string", description: "Search query" },
    },
    required: ["query"],
    additionalProperties: false,
  },
  remember_fact: {
    type: "object",
    properties: {
      fact: { type: "string", description: "A short durable fact to remember for this user/session" },
    },
    required: ["fact"],
    additionalProperties: false,
  },
  recall_facts: {
    type: "object",
    properties: {
      query: { type: "string", description: "What to search for in saved facts" },
    },
    required: ["query"],
    additionalProperties: false,
  },
  open_url: {
    type: "object",
    properties: {
      url: { type: "string", description: "https URL to open" },
      reason: { type: "string", description: "One sentence explaining why this URL is being opened" },
    },
    required: ["url", "reason"],
    additionalProperties: false,
  },
} as const satisfies Record<string, Record<string, unknown>>;

export const toolDefinitions: OpenAiToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "get_current_time",
      description: "Return the current local time in the user's timezone.",
      parameters: jsonSchema.get_current_time,
    },
  },
  {
    type: "function",
    function: {
      name: "get_weather",
      description: "Get a short current-conditions summary for a location.",
      parameters: jsonSchema.get_weather,
    },
  },
  {
    type: "function",
    function: {
      name: "web_lookup",
      description:
        "Lightweight instant-answer lookup (may be empty). Use for quick facts, not deep research.",
      parameters: jsonSchema.web_lookup,
    },
  },
  {
    type: "function",
    function: {
      name: "remember_fact",
      description: "Store a user preference or durable fact for later retrieval.",
      parameters: jsonSchema.remember_fact,
    },
  },
  {
    type: "function",
    function: {
      name: "recall_facts",
      description: "Search previously stored facts by meaning-ish keyword match.",
      parameters: jsonSchema.recall_facts,
    },
  },
  {
    type: "function",
    function: {
      name: "open_url",
      description:
        "Ask the desktop app to open a URL externally. The user may need to approve in a dialog.",
      parameters: jsonSchema.open_url,
    },
  },
];

export type ToolExecuteContext = {
  timezone: string;
  locale: string;
  sessionId: string;
  remember: (fact: string) => Promise<void>;
  recall: (query: string) => Promise<string[]>;
  openUrlRequest: (input: { url: string; reason: string }) => Promise<{ approved: boolean }>;
  /** Invoked after the user approves opening a URL (desktop should open externally). */
  openUrl?: (url: string) => void;
};

async function geocodeLocation(query: string): Promise<{ lat: number; lon: number; display: string } | null> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "json");
  url.searchParams.set("limit", "1");

  const res = await fetch(url.toString(), {
    headers: {
      "User-Agent": "JarvisAssistant/0.1 (contact: local)",
    },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as Array<{ lat: string; lon: string; display_name: string }>;
  const hit = data[0];
  if (!hit) return null;
  return { lat: Number(hit.lat), lon: Number(hit.lon), display: hit.display_name };
}

async function fetchWeather(lat: number, lon: number): Promise<string> {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", String(lat));
  url.searchParams.set("longitude", String(lon));
  url.searchParams.set("current", "temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m");
  url.searchParams.set("wind_speed_unit", "mph");
  url.searchParams.set("temperature_unit", "fahrenheit");

  const res = await fetch(url.toString());
  if (!res.ok) return `Weather request failed (${res.status}).`;
  const json = (await res.json()) as {
    current?: {
      temperature_2m?: number;
      relative_humidity_2m?: number;
      weather_code?: number;
      wind_speed_10m?: number;
    };
  };
  const c = json.current;
  if (!c) return "Weather response missing current conditions.";
  const parts = [
    `Temperature: ${c.temperature_2m ?? "?"}°F`,
    `Humidity: ${c.relative_humidity_2m ?? "?"}%`,
    `Wind: ${c.wind_speed_10m ?? "?"} mph`,
    `Weather code: ${c.weather_code ?? "?"}`,
  ];
  return parts.join("\n");
}

async function duckDuckLookup(query: string): Promise<string> {
  const url = new URL("https://api.duckduckgo.com/");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "json");
  url.searchParams.set("no_redirect", "1");
  url.searchParams.set("no_html", "1");

  const res = await fetch(url.toString());
  if (!res.ok) return `Lookup failed (${res.status}).`;
  const json = (await res.json()) as {
    AbstractText?: string;
    AbstractURL?: string;
    Heading?: string;
    Answer?: string;
    RelatedTopics?: Array<{ Text?: string }>;
  };

  const chunks: string[] = [];
  if (json.Answer) chunks.push(`Answer: ${json.Answer}`);
  if (json.AbstractText) {
    chunks.push(`Summary: ${json.AbstractText}`);
    if (json.AbstractURL) chunks.push(`Source: ${json.AbstractURL}`);
  }
  if (json.Heading) chunks.push(`Heading: ${json.Heading}`);
  const related = (json.RelatedTopics ?? [])
    .map((t) => t.Text)
    .filter(Boolean)
    .slice(0, 3) as string[];
  if (related.length) chunks.push(`Related:\n- ${related.join("\n- ")}`);

  if (!chunks.length) return "No instant answer available for that query.";
  return chunks.join("\n");
}

export async function executeTool(
  name: string,
  rawArgs: unknown,
  ctx: ToolExecuteContext
): Promise<{ ok: boolean; content: string }> {
  try {
    switch (name) {
      case "get_current_time": {
        getCurrentTimeSchema.parse(rawArgs);
        const fmt = new Intl.DateTimeFormat(ctx.locale, {
          timeZone: ctx.timezone,
          dateStyle: "full",
          timeStyle: "long",
        });
        return { ok: true, content: fmt.format(new Date()) };
      }
      case "get_weather": {
        const args = getWeatherSchema.parse(rawArgs);
        const geo = await geocodeLocation(args.location);
        if (!geo) return { ok: false, content: `Could not geocode location: ${args.location}` };
        const wx = await fetchWeather(geo.lat, geo.lon);
        return { ok: true, content: `Location: ${geo.display}\n${wx}` };
      }
      case "web_lookup": {
        const args = webLookupSchema.parse(rawArgs);
        const text = await duckDuckLookup(args.query);
        return { ok: true, content: text };
      }
      case "remember_fact": {
        const args = rememberFactSchema.parse(rawArgs);
        await ctx.remember(args.fact);
        return { ok: true, content: "Saved." };
      }
      case "recall_facts": {
        const args = recallFactsSchema.parse(rawArgs);
        const facts = await ctx.recall(args.query);
        if (!facts.length) return { ok: true, content: "No matching saved facts." };
        return { ok: true, content: facts.map((f, i) => `${i + 1}. ${f}`).join("\n") };
      }
      case "open_url": {
        const args = openUrlSchema.parse(rawArgs);
        const decision = await ctx.openUrlRequest({ url: args.url, reason: args.reason });
        if (!decision.approved) return { ok: true, content: "User declined to open the URL." };
        ctx.openUrl?.(args.url);
        return { ok: true, content: `Opened: ${args.url}` };
      }
      default:
        return { ok: false, content: `Unknown tool: ${name}` };
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return { ok: false, content: message };
  }
}
