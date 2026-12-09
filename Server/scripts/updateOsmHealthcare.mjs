import fs from "fs";
import path from "path";
import { pipeline } from "stream/promises";
import { fileURLToPath } from "url";
import parseOSM from "osm-pbf-parser";
import through2 from "through2";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_DIR = path.resolve(__dirname, "..");
const DATA_DIR = path.join(SERVER_DIR, "data");
const OUTPUT_FILE = path.join(DATA_DIR, "osm-healthcare-directory.json");
const PBF_URL =
  process.env.OSM_PBF_URL ||
  "https://download.geofabrik.de/asia/india/southern-zone-latest.osm.pbf";
const PBF_FILE = path.join(DATA_DIR, "southern-zone-latest.osm.pbf");

function classifyHealthcareTags(tags = {}) {
  const amenity = (tags.amenity || "").toLowerCase();
  const healthcare = (tags.healthcare || "").toLowerCase();

  if (amenity === "hospital" || healthcare === "hospital") {
    return "hospitals";
  }
  if (
    amenity === "clinic" ||
    amenity === "doctors" ||
    healthcare === "clinic" ||
    healthcare === "doctor"
  ) {
    return "clinics";
  }
  if (amenity === "pharmacy" || healthcare === "pharmacy") {
    return "pharmacies";
  }
  if (
    healthcare === "laboratory" ||
    amenity === "diagnostic" ||
    healthcare === "diagnostic"
  ) {
    return "diagnostics";
  }
  return null;
}

function buildOsmAddress(tags = {}) {
  if (typeof tags["addr:full"] === "string" && tags["addr:full"].trim()) {
    return tags["addr:full"].trim();
  }
  const parts = [
    tags["addr:housenumber"],
    tags["addr:street"],
    tags["addr:suburb"] || tags["addr:neighbourhood"],
    tags["addr:city"] || tags["addr:town"] || tags["addr:village"],
    tags["addr:state"],
    tags["addr:postcode"],
  ]
    .filter((v) => typeof v === "string" && v.trim().length > 0)
    .map((v) => v.trim());

  return parts.length > 0 ? parts.join(", ") : null;
}

function buildCompactRecord({ osmType, id, tags, lat, lng, category }) {
  const name =
    (typeof tags.name === "string" && tags.name.trim()) ||
    (typeof tags["name:en"] === "string" && tags["name:en"].trim()) ||
    null;
  const address = buildOsmAddress(tags);
  const phone =
    (typeof tags.phone === "string" && tags.phone.trim()) ||
    (typeof tags["contact:phone"] === "string" && tags["contact:phone"].trim()) ||
    null;
  const website =
    (typeof tags.website === "string" && tags.website.trim()) ||
    (typeof tags["contact:website"] === "string" && tags["contact:website"].trim()) ||
    null;

  return {
    id: `${osmType}/${id}`,
    cat: category,
    type: tags.healthcare || tags.amenity || category,
    name,
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    addr: address,
    phone,
    web: website,
  };
}

async function streamPbf(filePath, onItem) {
  const parser = parseOSM();
  await pipeline(
    fs.createReadStream(filePath),
    parser,
    through2.obj(function (items, _enc, next) {
      for (const item of items) {
        onItem(item);
      }
      next();
    })
  );
}

async function downloadPbf(url, destPath) {
  console.log(`[OSM Update] Downloading ${url} ...`);
  const res = await fetch(url);
  if (!res.ok || !res.body) {
    throw new Error(`Failed to download PBF: HTTP ${res.status}`);
  }
  const lastModified = res.headers.get("last-modified") || new Date().toUTCString();
  const tmpPath = `${destPath}.tmp`;
  const { Readable } = await import("stream");
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmpPath));
  fs.renameSync(tmpPath, destPath);
  const sizeMb = (fs.statSync(destPath).size / (1024 * 1024)).toFixed(2);
  console.log(`[OSM Update] Downloaded ${sizeMb} MB (Last-Modified: ${lastModified})`);
  return lastModified;
}

export async function extractHealthcareDirectory({
  pbfPath = PBF_FILE,
  outputPath = OUTPUT_FILE,
  lastModified = new Date().toUTCString(),
} = {}) {
  console.log("[OSM Update] Pass 1: scanning healthcare nodes, ways, and relations...");
  const nodeFacilities = [];
  const healthcareWays = [];
  const healthcareRelations = [];
  const neededNodeIds = new Set();
  const neededWayIds = new Set();

  await streamPbf(pbfPath, (item) => {
    const category = classifyHealthcareTags(item.tags);
    if (!category) return;

    if (item.type === "node" && typeof item.lat === "number" && typeof item.lon === "number") {
      nodeFacilities.push(
        buildCompactRecord({
          osmType: "node",
          id: item.id,
          tags: item.tags,
          lat: item.lat,
          lng: item.lon,
          category,
        })
      );
    } else if (item.type === "way" && Array.isArray(item.refs) && item.refs.length > 0) {
      healthcareWays.push({ id: item.id, tags: item.tags, refs: item.refs, category });
      for (const ref of item.refs) {
        neededNodeIds.add(ref);
      }
    } else if (
      item.type === "relation" &&
      Array.isArray(item.members) &&
      item.members.length > 0
    ) {
      healthcareRelations.push({
        id: item.id,
        tags: item.tags,
        members: item.members,
        category,
      });
      for (const m of item.members) {
        if (m.type === "node") neededNodeIds.add(m.ref);
        if (m.type === "way") neededWayIds.add(m.ref);
      }
    }
  });

  console.log(
    `[OSM Update] Pass 1 found ${nodeFacilities.length} nodes, ${healthcareWays.length} ways, ${healthcareRelations.length} relations.`
  );

  // Pass 2a: resolve relation member ways -> node refs
  const relationWayRefs = new Map();
  if (neededWayIds.size > 0) {
    console.log(`[OSM Update] Pass 2a: resolving ${neededWayIds.size} relation member ways...`);
    await streamPbf(pbfPath, (item) => {
      if (item.type === "way" && neededWayIds.has(item.id) && Array.isArray(item.refs)) {
        relationWayRefs.set(item.id, item.refs);
        for (const ref of item.refs) {
          neededNodeIds.add(ref);
        }
      }
    });
  }

  // Pass 2b: collect coordinates ONLY for neededNodeIds
  const nodeCoords = new Map();
  if (neededNodeIds.size > 0) {
    console.log(`[OSM Update] Pass 2b: resolving ${neededNodeIds.size} node coordinates for centroids...`);
    await streamPbf(pbfPath, (item) => {
      if (item.type === "node" && neededNodeIds.has(item.id)) {
        nodeCoords.set(item.id, { lat: item.lat, lng: item.lon });
      }
    });
  }

  const allFacilities = [...nodeFacilities];

  // Compute centroids for ways
  for (const w of healthcareWays) {
    let sumLat = 0;
    let sumLng = 0;
    let count = 0;
    for (const ref of w.refs) {
      const c = nodeCoords.get(ref);
      if (c) {
        sumLat += c.lat;
        sumLng += c.lng;
        count += 1;
      }
    }
    if (count > 0) {
      allFacilities.push(
        buildCompactRecord({
          osmType: "way",
          id: w.id,
          tags: w.tags,
          lat: sumLat / count,
          lng: sumLng / count,
          category: w.category,
        })
      );
    }
  }

  // Compute centroids for relations
  for (const rel of healthcareRelations) {
    let sumLat = 0;
    let sumLng = 0;
    let count = 0;
    for (const m of rel.members) {
      if (m.type === "node") {
        const c = nodeCoords.get(m.ref);
        if (c) {
          sumLat += c.lat;
          sumLng += c.lng;
          count += 1;
        }
      } else if (m.type === "way") {
        const refs = relationWayRefs.get(m.ref) || [];
        for (const ref of refs) {
          const c = nodeCoords.get(ref);
          if (c) {
            sumLat += c.lat;
            sumLng += c.lng;
            count += 1;
          }
        }
      }
    }
    if (count > 0) {
      allFacilities.push(
        buildCompactRecord({
          osmType: "relation",
          id: rel.id,
          tags: rel.tags,
          lat: sumLat / count,
          lng: sumLng / count,
          category: rel.category,
        })
      );
    }
  }

  if (allFacilities.length === 0) {
    throw new Error("Extracted 0 healthcare facilities; aborting to preserve previous directory.");
  }

  const categoryCounts = {
    hospitals: 0,
    clinics: 0,
    pharmacies: 0,
    diagnostics: 0,
  };
  for (const f of allFacilities) {
    if (Object.prototype.hasOwnProperty.call(categoryCounts, f.cat)) {
      categoryCounts[f.cat] += 1;
    }
  }

  const snapshotDate = new Date(lastModified).toISOString().slice(0, 10);
  const payload = {
    metadata: {
      source: "Geofabrik Southern Zone India OpenStreetMap Extract",
      sourceUrl: PBF_URL,
      license: "ODbL (© OpenStreetMap contributors)",
      lastModified,
      snapshotDate,
      generatedAt: new Date().toISOString(),
      totalCount: allFacilities.length,
      categoryCounts,
    },
    facilities: allFacilities,
  };

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const tmpOut = `${outputPath}.tmp`;
  fs.writeFileSync(tmpOut, JSON.stringify(payload));
  fs.renameSync(tmpOut, outputPath);

  const outMb = (fs.statSync(outputPath).size / (1024 * 1024)).toFixed(2);
  console.log(
    `[OSM Update] Saved ${allFacilities.length} facilities (${outMb} MB) to ${outputPath}`
  );
  console.log("[OSM Update] Category counts:", categoryCounts);
  return payload.metadata;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  (async () => {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const skipDownload = process.argv.includes("--skip-download");
    const keepPbf = process.argv.includes("--keep-pbf");

    try {
      let lastModified = new Date().toUTCString();
      if (!skipDownload || !fs.existsSync(PBF_FILE)) {
        lastModified = await downloadPbf(PBF_URL, PBF_FILE);
      } else {
        lastModified = fs.statSync(PBF_FILE).mtime.toUTCString();
      }

      await extractHealthcareDirectory({ pbfPath: PBF_FILE, outputPath: OUTPUT_FILE, lastModified });

      if (!keepPbf && fs.existsSync(PBF_FILE)) {
        fs.unlinkSync(PBF_FILE);
        console.log("[OSM Update] Removed temporary raw PBF file to save disk space.");
      }
    } catch (err) {
      console.error("[OSM Update] FAILED:", err.message);
      console.error("[OSM Update] Previous directory (if any) was preserved.");
      process.exit(1);
    }
  })();
}
