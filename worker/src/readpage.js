// Read a photo of a printed field log page ("LAKE VISIT · v2") with Workers AI.
// The phone shows the result for checking; nothing posts from here, and the photo
// and the answer are not kept. Free plan: Workers AI's daily free allowance.
import { requireDevice } from "./auth.js";
import { HttpError, json, now, readJson } from "./http.js";
import { decodePhoto, GRADES } from "./reports.js";

// Tried in order: if one fails or answers with no JSON, the next gets the photo.
export const MODELS = ["@cf/meta/llama-4-scout-17b-16e-instruct", "@cf/meta/llama-3.2-11b-vision-instruct"];
const DAILY_READS = 20;

const SURFACES = ["glassy", "bumpy", "ridges", "cracks", "frost", "slush", "refrozen", "chewed", "snow"];
const CONDITIONS = ["skated", "rough", "snow", "water"];
const STAGES = ["open", "edges", "partial", "full"];
// Inches and °F, inclusive.
const RANGES = { total_in: [0, 60], clear_in: [0, 60], white_in: [0, 60], snow_in: [0, 120], shore_snow_in: [0, 120],
  air_f: [-60, 70], water_f: [30, 86] };

const PROMPT = `This is a photo of a filled-in paper form, a "Lake visit" page from an ice skating field log.
Its header says "LAKE VISIT · v2". Read the handwriting and the ticked boxes.

The page, top to bottom:
- Date: written on a line as month/day/year. Time: as written (12- or 24-hour, maybe am/pm).
- Lake (print clearly): a lake name. With, Location / GPS / elevation: ignore.
- Weather: Air °F/°C, a number written on a line (may be negative). If it is marked C, convert to °F. Wind: one ticked box, 0 1 2 3. Wx: ignore.
- Since last visit: a short handwritten line.
- Condition: one ticked box: Skated, Rough, Snow on ice, Open water.
- Freeze-up: one ticked box: Open, Edges, Partly, Fully covered.
- Grade: one ticked letter A B C D F, then one ticked box +, none or −.
- Surface: any ticked boxes: Glassy, Bumpy, Ridges, Cracks, Hoarfrost, Slush, Refrozen, Chewed, Snow.
- A table headed Depth (in), with columns Site 1, Site 2, Site 3, Estimate and rows Total ice,
  Clear ice, White ice, Snow on ice, each a handwritten number of inches, maybe with a decimal;
  and Slush, Yes or No ticked per site. Estimate is the skater's guess, not a measurement.
  A number written beside a row label, outside the site columns, is that row's value for Site 1.
- Water near shore °F/°C (if marked C, convert to °F) and Snow on shore (in): handwritten numbers.
- What made it rough?: a handwritten line. Notes: handwritten lines. Ignore the sketch.

People write in the field with cold hands, so:
- A number may be written beside its boxes, across them, or in the row's label column instead of in the boxes.
  Read it wherever it is on that row.
- A temperature may be in Celsius, with a C after it (e.g. "-2C" or "-2 C"), sometimes beside the box or in the
  Weather heading. Convert it to °F (F = C x 9/5 + 32) and round to a whole number.
- The lake line may name two lakes, e.g. "Bergan / Little Campbell". Copy it as written.
- Copy handwritten notes as written; don't correct them.

Answer with one JSON object only, no other text, exactly these keys:
{"page": "lake_visit_v2" or "unknown" if this is not such a page,
 "date": "YYYY-MM-DD", "time": "HH:MM", "lake": string,
 "condition": "skated" | "rough" | "snow" | "water",
 "grade": letter plus "+" or "-" or nothing, e.g. "B+", "C", "A-",
 "stage": "open" | "edges" | "partial" | "full",
 "wind": 0 | 1 | 2 | 3, "air_f": number,
 "surface": list of "glassy" "bumpy" "ridges" "cracks" "frost" "slush" "refrozen" "chewed" "snow",
 "sites": [{"total_in": number, "clear_in": number, "white_in": number, "snow_in": number, "slush": true | false}, one per site written],
 "estimate": {"total_in": number, "clear_in": number, "white_in": number, "snow_in": number},
 "water_f": number, "shore_snow_in": number,
 "rough_cause": string, "since_last": string, "notes": string,
 "unsure": list of the keys you could not read confidently, e.g. "grade" or "sites.1.clear_in"}
Use null for anything blank or unreadable and list such fields in unsure.`;

// How each model wants the photo.
const INPUTS = {
  "@cf/meta/llama-3.2-11b-vision-instruct": (b64, bytes) => ({
    messages: [{ role: "user", content: PROMPT }], image: [...bytes], max_tokens: 900,
  }),
  "@cf/meta/llama-4-scout-17b-16e-instruct": (b64) => ({
    messages: [{ role: "user", content: [
      { type: "text", text: PROMPT },
      { type: "image_url", image_url: { url: `data:image/jpeg;base64,${b64}` } },
    ] }],
    max_tokens: 900,
  }),
};

function text(v, max) {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

// The model's answer, checked: anything out of range or not allowed becomes null and goes in unsure.
export function cleanRead(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const unsure = new Set(Array.isArray(r.unsure) ? r.unsure.filter((u) => typeof u === "string").slice(0, 50) : []);
  const pick = (key, ok, value = r[key]) => {
    if (value == null || value === "") return null;
    if (ok(value)) return value;
    unsure.add(key);
    return null;
  };
  const num = (key, value) => {
    const [lo, hi] = RANGES[key.split(".").pop()];
    return pick(key, (v) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi, value);
  };
  const oneOf = (list) => (v) => list.includes(v);
  const depths = (prefix, s) => ({
    total_in: num(`${prefix}.total_in`, s.total_in),
    clear_in: num(`${prefix}.clear_in`, s.clear_in),
    white_in: num(`${prefix}.white_in`, s.white_in),
    snow_in: num(`${prefix}.snow_in`, s.snow_in),
  });
  const sites = (Array.isArray(r.sites) ? r.sites : []).slice(0, 3).map((s, i) => {
    const site = s && typeof s === "object" ? s : {};
    return { ...depths(`sites.${i}`, site), slush: pick(`sites.${i}.slush`, (v) => typeof v === "boolean", site.slush) };
  });
  const est = r.estimate && typeof r.estimate === "object" ? r.estimate : {};
  const read = {
    page: r.page === "lake_visit_v2" ? "lake_visit_v2" : "unknown",
    date: pick("date", (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)),
    time: pick("time", (v) => typeof v === "string" && /^\d{1,2}:\d{2}$/.test(v)),
    lake: text(r.lake, 200),
    condition: pick("condition", oneOf(CONDITIONS)),
    grade: pick("grade", oneOf(GRADES)),
    stage: pick("stage", oneOf(STAGES)),
    wind: pick("wind", (v) => Number.isInteger(v) && v >= 0 && v <= 3),
    air_f: num("air_f", r.air_f),
    surface: (Array.isArray(r.surface) ? r.surface : []).filter((s) => SURFACES.includes(s))
      .filter((s, i, a) => a.indexOf(s) === i),
    sites,
    estimate: depths("estimate", est),
    water_f: num("water_f", r.water_f),
    shore_snow_in: num("shore_snow_in", r.shore_snow_in),
    rough_cause: text(r.rough_cause, 200),
    since_last: text(r.since_last, 200),
    notes: text(r.notes, 1000),
  };
  return { ...read, unsure: [...unsure] };
}

// The first balanced {...} in the answer, parsed; null if there is none.
function firstObject(answer) {
  if (answer && typeof answer === "object") return answer;
  if (typeof answer !== "string") return null;
  for (let start = answer.indexOf("{"); start !== -1; start = answer.indexOf("{", start + 1)) {
    let depth = 0, inString = false, escaped = false;
    for (let i = start; i < answer.length; i++) {
      const ch = answer[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') inString = false;
      } else if (ch === '"') inString = true;
      else if (ch === "{") depth++;
      else if (ch === "}" && --depth === 0) {
        try { return JSON.parse(answer.slice(start, i + 1)); } catch { break; }
      }
    }
  }
  return null;
}

// Some models (Llama 3.2 Vision) answer every call with "submit the prompt 'agree'" until
// their license has been accepted once for the account; accept it and ask again.
async function runModel(env, model, input) {
  try {
    return await env.AI.run(model, input);
  } catch (e) {
    if (!/'agree'/i.test(String(e && e.message))) throw e;
    await env.AI.run(model, { prompt: "agree" });
    return env.AI.run(model, input);
  }
}

export async function readPage(env, request) {
  const f = await requireDevice(env, request);
  const body = await readJson(request);
  const bytes = decodePhoto(body.photo);
  const since = new Date(Date.now() - 86400e3).toISOString();
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM page_reads WHERE friend_id = ? AND created_at > ?")
    .bind(f.id, since).first();
  if (n >= DAILY_READS) throw new HttpError(429, `That's ${DAILY_READS} pages today, try again tomorrow`);
  // The owner may try one model alone (tools/try_read_page.py); everyone else gets the fallback chain.
  const order = f.role === "owner" && MODELS.includes(body.model) ? [body.model] : MODELS;
  await env.DB.prepare("INSERT INTO page_reads (friend_id, created_at) VALUES (?, ?)").bind(f.id, now()).run();
  const failures = [];
  for (const model of order) {
    let answer;
    try {
      answer = (await runModel(env, model, INPUTS[model](body.photo, bytes)))?.response;
    } catch (e) {
      failures.push({ model, why: String(e && e.message || e).slice(0, 300), threw: true });
      continue;
    }
    const raw = firstObject(answer);
    if (raw) return json({ read: cleanRead(raw) });
    failures.push({ model, why: `no JSON in the answer: ${String(answer).slice(0, 200)}`, threw: false });
  }
  // Every model failed. Logged for the dashboard (Workers Logs); the owner also sees why.
  console.error("read-page failed", JSON.stringify(failures));
  const allowance = failures.some((x) => /allocation|neurons|quota/i.test(x.why));
  const error = allowance ? "The page reader is out of free reads for today; fill it in by hand"
    : failures.every((x) => !x.threw) ? "Couldn't read the page" : "The page reader is busy, try again later";
  const status = !allowance && failures.every((x) => !x.threw) ? 502 : 503;
  const out = { error };
  if (f.role === "owner") out.detail = failures.map((x) => `${x.model.split("/").pop()}: ${x.why}`).join(" | ");
  return json(out, status);
}
