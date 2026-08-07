# How to add a new county
## Step 1
Targeted Extraction via Overpass Turbo
Querying infrastructure by specific county boundaries
To process by county, you must stop using the map's bounding box (bbox) and instead instruct Overpass to search within a specific administrative boundary.
Go to Overpass Turbo and use this updated query, changing the "name" field for each county you wish to extract:

**For railway lines:**
```
[out:json]
[timeout:25];
// Define the specific county here
area["name"="Lancashire"]["admin_level"="6"]->.searchArea;
(
way["railway"="rail"](area.searchArea);
way["railway"="disused"](area.searchArea);
way["railway"="abandoned"](area.searchArea);
way["historic"="railway"](area.searchArea);
);
out body;
>;
out skel qt;
```
**For stations:**
```
[out:json][timeout:25];
// Target the specific county administrative boundary
area["name"="Lancashire"]["admin_level"="6"]->.searchArea;

(
node["railway"="station"](area.searchArea);
node["railway"="halt"](area.searchArea);
node["historic"="railway_station"](area.searchArea);
node["railway"="disused_station"](area.searchArea);
node["disused:railway"="station"](area.searchArea);
node["abandoned:railway"="station"](area.searchArea);
);
out body;
>;
out skel qt;
```
Click Export -> Download/Copy as GeoJSON. Repeat this process for Yorkshire, Cheshire, or any other county, saving them as lancashire.geojson, yorkshire.geojson, etc.

Save those .geojson files in the raw_data directory, ensure they're named after the counties which they represent.


## Step 2
Run process-railways.js or process-stations.js (depending on if you have railways or stations).

Add the new county's name to the array at the start of app.jsx after processing both stations and railways.

## Step 3
Manually go through and add opening and closing dates for these new lines, and stitch together any data the script missed.

Repeat for stations and you've added a new county :)