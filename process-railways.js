import fs from 'fs';
import path from 'path';

const INPUT_DIR = './raw_data';
const OUTPUT_DIR = './public';

if (!fs.existsSync(OUTPUT_DIR)) {
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

const files = fs.readdirSync(INPUT_DIR).filter(file => file.endsWith('.geojson') && !file.includes('stations_'));

if (files.length === 0) {
    console.error("❌ No railway .geojson files found in the raw_data directory.");
    process.exit(1);
}

// Snapping tolerance (roughly 0.11 metres)
const isSameCoord = (p1, p2) => Math.abs(p1[0] - p2[0]) < 1e-6 && Math.abs(p1[1] - p2[1]) < 1e-6;

// Helper to format coordinates into a strict string key for lightning-fast dictionary lookups
const coordToStr = (c) => `${c[0].toFixed(6)},${c[1].toFixed(6)}`;

files.forEach(file => {
    const countyName = path.basename(file, '.geojson').replace('railways_', '');
    const inputPath = path.join(INPUT_DIR, file);
    const outputPath = path.join(OUTPUT_DIR, `railways_${countyName}.json`);

    console.log(`⏳ Processing railways for ${countyName}...`);

    const rawData = JSON.parse(fs.readFileSync(inputPath, 'utf8'));

    const rawSegments = [];
    const namedNodeMap = new Map();

    // STEP 1: Extract all segments and map the named coordinates
    rawData.features.forEach(feature => {
        const props = feature.properties || {};
        const name = props.name; // Might be undefined
        const opened = parseInt(props.start_date) || 1850;
        const closed = props.end_date ? parseInt(props.end_date) : 2050;

        if (feature.geometry && feature.geometry.type === 'LineString') {
            const coords = feature.geometry.coordinates;

            // Strict normalisation
            if (Array.isArray(coords) && coords.length > 1 && Array.isArray(coords[0])) {
                rawSegments.push({ name, opened, closed, segment: coords });

                // If this segment has a name, log all of its coordinates into our dictionary
                if (name) {
                    coords.forEach(coord => {
                        namedNodeMap.set(coordToStr(coord), name);
                    });
                }
            }
        }
    });

    // STEP 2: Viral Name Propagation (The Assimilation Loop)
    // We run this loop continuously until a full pass happens where no new names are inherited.
    let assimilatedAny = true;
    while (assimilatedAny) {
        assimilatedAny = false;

        rawSegments.forEach(item => {
            if (!item.name) {
                // Check if any coordinate in this unnamed segment touches a named coordinate
                for (let coord of item.segment) {
                    const matchedName = namedNodeMap.get(coordToStr(coord));

                    if (matchedName) {
                        item.name = matchedName; // Inherit the name!

                        // Add this segment's coordinates to the map so it can pass the name on to others
                        item.segment.forEach(c => namedNodeMap.set(coordToStr(c), matchedName));
                        assimilatedAny = true;
                        break; // Move to the next segment
                    }
                }
            }
        });
    }

    // Default anything that is completely isolated from the network
    rawSegments.forEach(item => {
        if (!item.name) item.name = "Unnamed Railway";
    });

    // STEP 3: Group by Name AND Dates
    // Grouping by date ensures a newer spur that inherited a historic mainline's name
    // doesn't accidentally adopt the mainline's historic opening date.
    const linesByKey = {};

    rawSegments.forEach(item => {
        const key = `${item.name}|${item.opened}|${item.closed}`;

        if (!linesByKey[key]) {
            linesByKey[key] = {
                name: item.name,
                opened: item.opened,
                closed: item.closed,
                segments: []
            };
        }
        linesByKey[key].segments.push(item.segment);
    });

    const processedLines = [];

    // STEP 4: Recursive Spatial Stitching
    Object.values(linesByKey).forEach(line => {
        let stitchedPaths = [...line.segments];
        let mergedInPass = true;

        while (mergedInPass) {
            mergedInPass = false;

            for (let i = 0; i < stitchedPaths.length; i++) {
                for (let j = stitchedPaths.length - 1; j > i; j--) {
                    const pathA = stitchedPaths[i];
                    const pathB = stitchedPaths[j];

                    const startA = pathA[0];
                    const endA = pathA[pathA.length - 1];
                    const startB = pathB[0];
                    const endB = pathB[pathB.length - 1];

                    if (isSameCoord(endA, startB)) {
                        stitchedPaths[i] = [...pathA, ...pathB.slice(1)];
                        stitchedPaths.splice(j, 1);
                        mergedInPass = true;
                    } else if (isSameCoord(endA, endB)) {
                        stitchedPaths[i] = [...pathA, ...[...pathB].reverse().slice(1)];
                        stitchedPaths.splice(j, 1);
                        mergedInPass = true;
                    } else if (isSameCoord(startA, endB)) {
                        stitchedPaths[i] = [...pathB, ...pathA.slice(1)];
                        stitchedPaths.splice(j, 1);
                        mergedInPass = true;
                    } else if (isSameCoord(startA, startB)) {
                        stitchedPaths[i] = [...[...pathB].reverse(), ...pathA.slice(1)];
                        stitchedPaths.splice(j, 1);
                        mergedInPass = true;
                    }
                }
            }
        }

        processedLines.push({
            name: line.name,
            opened: line.opened,
            closed: line.closed,
            paths: stitchedPaths
        });
    });

    fs.writeFileSync(outputPath, JSON.stringify(processedLines, null, 2));
    console.log(`✅ Successfully generated railways_${countyName}.json (${processedLines.length} consolidated lines built)`);
});

console.log("🚂 All railway counties processed, stitched, and strictly normalised!");