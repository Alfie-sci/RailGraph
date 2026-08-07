import fs from 'fs';
import path from 'path';

// 1. Directory Configuration
const INPUT_DIR = './raw_data';
const OUTPUT_DIR = './public';

if (!fs.existsSync(OUTPUT_DIR)) {
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

// Find all GeoJSON files that contain station data
const files = fs.readdirSync(INPUT_DIR).filter(file => file.endsWith('.geojson') && file.includes('stations_'));

if (files.length === 0) {
    console.error("❌ No station .geojson files found. (Ensure they are named like 'stations_lancashire.geojson')");
    process.exit(1);
}

files.forEach(file => {
    // Extract the county name (e.g., 'stations_lancashire.geojson' -> 'lancashire')
    const countyName = file.replace('stations_', '').replace('.geojson', '');
    const inputPath = path.join(INPUT_DIR, file);
    const outputPath = path.join(OUTPUT_DIR, `stations_${countyName}.json`);

    console.log(`⏳ Normalising stations for ${countyName}...`);

    const rawData = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
    const stationsByName = {};

    // 2. Parse Properties and Map to Schema
    rawData.features.forEach(feature => {
        // Ensure we are strictly dealing with Point data
        if (feature.geometry && feature.geometry.type === 'Point') {
            const props = feature.properties || {};
            const name = props.name;

            // Skip unnamed points
            if (!name) return;

            // Apply algorithmic fallbacks for missing historical dates
            const opened = parseInt(props.start_date) || 1850;
            const closed = props.end_date ? parseInt(props.end_date) : 2050;
            const reopened = props.reopened_date ? parseInt(props.reopened_date) : undefined;

            // Convert OSM Wikipedia format ("en:Carlisle railway station") to standard URL
            let wikiUrl;
            if (props.wikipedia) {
                let wikiTitle = props.wikipedia;
                if (wikiTitle.startsWith('en:')) {
                    wikiTitle = wikiTitle.substring(3);
                }
                wikiUrl = `https://en.wikipedia.org/wiki/${wikiTitle}`;
            }

            // Deduplication: OSM often maps multiple platforms as separate nodes for a single station.
            // By keying the object by name, we ensure only one node per station is rendered.
            if (!stationsByName[name]) {
                const stationObj = {
                    name: name,
                    coordinates: feature.geometry.coordinates,
                    opened: opened,
                    closed: closed
                };

                // Only append optional keys if they exist in the raw data
                if (reopened) stationObj.reopened = reopened;
                if (wikiUrl) stationObj.wikipedia = wikiUrl;

                stationsByName[name] = stationObj;
            }
        }
    });

    // Convert the mapped object back into a flat array for the ScatterplotLayer
    const processedStations = Object.values(stationsByName);

    // 3. Output the fully formatted JSON array
    fs.writeFileSync(outputPath, JSON.stringify(processedStations, null, 2));
    console.log(`✅ Successfully generated stations_${countyName}.json (${processedStations.length} unique stations mapped)`);
});

console.log("🚉 All station files processed and strictly normalised!");