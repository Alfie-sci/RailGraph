import { useState, useEffect, useRef, useCallback } from 'react';
import DeckGL from '@deck.gl/react';
import { TripsLayer } from '@deck.gl/geo-layers';
import { ScatterplotLayer } from '@deck.gl/layers';
import Map from 'react-map-gl/maplibre';
import 'maplibre-gl/dist/maplibre-gl.css';
import logo from './assets/logo.svg';

const COUNTIES = ['lancashire', 'cumbria'];

const INITIAL_VIEW_STATE = {
    longitude: -2.702,
    latitude: 53.801,
    zoom: 9,
    minZoom: 6,
    maxZoom: 16,
    pitch: 0,
    bearing: 0
};

const osmMapStyle = {
    version: 8,
    sources: {
        'osm-tiles': {
            type: 'raster',
            tiles: [
                'https://a.tile.openstreetmap.org/{z}/{x}/{y}.png',
                'https://b.tile.openstreetmap.org/{z}/{x}/{y}.png',
                'https://c.tile.openstreetmap.org/{z}/{x}/{y}.png'
            ],
            tileSize: 256,
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        }
    },
    layers: [{ id: 'osm-tiles-layer', type: 'raster', source: 'osm-tiles' }]
};

const eraMarkers = [
    { year: 1830, label: "Dawn of the Railways" },
    { year: 1923, label: "Big Four" },
    { year: 1948, label: "British Railways" },
    { year: 1994, label: "Privatisation" }
];

export default function App() {
    const [viewState, setViewState] = useState(INITIAL_VIEW_STATE);

    const [currentYear, setCurrentYear] = useState(1830);
    const [isPlaying, setIsPlaying] = useState(true);
    const [railData, setRailData] = useState([]);
    const [stationData, setStationData] = useState([]);
    const [hoverInfo, setHoverInfo] = useState(null);
    const [selectedStation, setSelectedStation] = useState(null);

    const [isMobile, setIsMobile] = useState(
        typeof window !== 'undefined' ? window.innerWidth < 768 : false
    );
    const [isMobilePanelOpen, setIsMobilePanelOpen] = useState(false);

    const requestRef = useRef();
    const yearRef = useRef(1830);

    useEffect(() => {
        const handleResize = () => {
            const mobileState = window.innerWidth < 768;
            setIsMobile(mobileState);
            if (!mobileState) setIsMobilePanelOpen(false);
        };
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    useEffect(() => {
        const railwayPromises = COUNTIES.map(county =>
            fetch(`/railways_${county}.json`)
                .then(res => {
                    if (!res.ok) {
                        console.warn(`Railways file not found for ${county}, skipping.`);
                        return [];
                    }
                    return res.json();
                })
                .catch(() => [])
        );

        const stationPromises = COUNTIES.map(county =>
            fetch(`/stations_${county}.json`)
                .then(res => {
                    if (!res.ok) return [];
                    return res.json();
                })
                .catch(() => [])
        );

        Promise.all([
            Promise.all(railwayPromises),
            Promise.all(stationPromises)
        ])
            .then(([railDataArrays, stationDataArrays]) => {
                const combinedRailData = railDataArrays.flat();
                const combinedStationData = stationDataArrays.flat();

                const transformedData = combinedRailData.flatMap(line => {
                    const openYear = line.opened;
                    const closeYear = line.closed;
                    const startYear = openYear - 5;

                    const allCoords = line.paths.flat();
                    if (allCoords.length === 0) return [];

                    let origin = allCoords[0];
                    allCoords.forEach(coord => {
                        if (coord[1] < origin[1]) origin = coord;
                    });

                    let maxDistance = 0;
                    allCoords.forEach(coord => {
                        const dist = Math.hypot(coord[0] - origin[0], coord[1] - origin[1]);
                        if (dist > maxDistance) maxDistance = dist;
                    });

                    return line.paths.map(segmentCoords => {
                        const generatedTimestamps = segmentCoords.map(coord => {
                            if (maxDistance === 0) return startYear;
                            const dist = Math.hypot(coord[0] - origin[0], coord[1] - origin[1]);
                            const distanceRatio = dist / maxDistance;
                            return startYear + (distanceRatio * 5);
                        });

                        const startDist = Math.hypot(segmentCoords[0][0] - origin[0], segmentCoords[0][1] - origin[1]);
                        const endDist = Math.hypot(segmentCoords[segmentCoords.length-1][0] - origin[0], segmentCoords[segmentCoords.length-1][1] - origin[1]);

                        let finalPath = segmentCoords;
                        let finalTimestamps = generatedTimestamps;

                        if (startDist > endDist) {
                            finalPath = [...segmentCoords].reverse();
                            finalTimestamps = [...generatedTimestamps].reverse();
                        }

                        return {
                            name: line.name,
                            path: finalPath,
                            timestamps: finalTimestamps,
                            opened: openYear,
                            closed: closeYear
                        };
                    });
                });

                const validLines = transformedData.filter(d => d.path.length > 1);
                setRailData(validLines);
                setStationData(combinedStationData);
            })
            .catch(error => console.error("Error loading data:", error));
    }, []);

    const animate = useCallback(() => {
        yearRef.current += 0.05;

        if (yearRef.current >= 2026) {
            yearRef.current = 2026;
            setCurrentYear(2026);
            setIsPlaying(false);
        } else {
            setCurrentYear(yearRef.current);
            requestRef.current = requestAnimationFrame(animate);
        }
    }, []);

    useEffect(() => {
        if (isPlaying) {
            requestRef.current = requestAnimationFrame(animate);
        } else {
            cancelAnimationFrame(requestRef.current);
        }
        return () => cancelAnimationFrame(requestRef.current);
    }, [isPlaying, animate]);

    const animatedData = railData.map((d, index) => {
        if (currentYear < d.closed) return { ...d, id: d.name + index };
        const removalProgress = (currentYear - d.closed) / 5;
        if (removalProgress >= 1) return null;

        const totalPoints = d.path.length;
        const exactKeepIndex = (totalPoints - 1) * (1 - removalProgress);
        const keepCount = Math.ceil(exactKeepIndex) + 1;

        let newPath = d.path.slice(0, keepCount);
        let newTimestamps = d.timestamps.slice(0, keepCount);

        if (keepCount > 1 && exactKeepIndex < totalPoints - 1) {
            const floorIndex = Math.floor(exactKeepIndex);
            const ceilIndex = Math.ceil(exactKeepIndex);
            const remainder = exactKeepIndex - floorIndex;

            const p1 = d.path[floorIndex];
            const p2 = d.path[ceilIndex];

            if (p1 && p2) {
                const interpX = p1[0] + (p2[0] - p1[0]) * remainder;
                const interpY = p1[1] + (p2[1] - p1[1]) * remainder;
                newPath[newPath.length - 1] = [interpX, interpY];

                const t1 = d.timestamps[floorIndex];
                const t2 = d.timestamps[ceilIndex];
                newTimestamps[newTimestamps.length - 1] = t1 + (t2 - t1) * remainder;
            }
        }

        return { ...d, id: d.name + index, path: newPath, timestamps: newTimestamps };
    }).filter(Boolean);

    const getStationPeriods = (station) => {
        if (station.periods) return station.periods;
        if (station.reopened) {
            return [
                { opened: station.opened, closed: station.closed },
                { opened: station.reopened, closed: 2050 }
            ];
        }
        return [{ opened: station.opened, closed: station.closed }];
    };

    const ANIMATION_YEARS = 2;

    const getStationScale = (station) => {
        const periods = getStationPeriods(station);
        for (let p of periods) {
            if (currentYear >= p.opened && currentYear < p.closed + ANIMATION_YEARS) {
                if (currentYear < p.opened + ANIMATION_YEARS) {
                    return (currentYear - p.opened) / ANIMATION_YEARS;
                }
                if (currentYear < p.closed) return 1;
                if (currentYear < p.closed + ANIMATION_YEARS) {
                    return 1 - ((currentYear - p.closed) / ANIMATION_YEARS);
                }
            }
        }
        return 0;
    };

    const activeStations = stationData.filter(station => {
        const periods = getStationPeriods(station);
        return periods.some(p => currentYear >= p.opened && currentYear < p.closed + ANIMATION_YEARS);
    });

    const currentZoom = viewState.zoom;
    let zoomMultiplier = 1;
    if (currentZoom <= 9) {
        zoomMultiplier = Math.max(0.25, 1 - ((9 - currentZoom) * 0.25));
    } else {
        zoomMultiplier = Math.min(1.5, 1 + ((currentZoom - 9) * 0.1));
    }

    const layers = [
        new TripsLayer({
            id: 'rail-trips',
            data: animatedData,
            pickable: true,
            getPath: d => d.path,
            getTimestamps: d => d.timestamps,
            getColor: d => {
                if (hoverInfo?.object?.name === d.name && hoverInfo.layer.id === 'rail-trips') return [255, 165, 0];
                if (currentYear >= d.closed) return [120, 120, 120];
                return [0, 51, 102];
            },
            updateTriggers: { getColor: [currentYear, hoverInfo] },
            opacity: 1.0,
            widthMinPixels: 5,
            rounded: true,
            trailLength: 10000,
            currentTime: currentYear
        }),

        new ScatterplotLayer({
            id: 'stations',
            data: activeStations,
            pickable: true,
            getPosition: d => d.coordinates,
            getFillColor: [255, 255, 255],
            getLineColor: d => {
                if (hoverInfo?.object?.name === d.name && hoverInfo.layer.id === 'stations') return [255, 165, 0];
                return [0, 0, 0];
            },
            stroked: true,
            radiusUnits: 'pixels',
            lineWidthUnits: 'pixels',

            getRadius: d => (5 * zoomMultiplier) * getStationScale(d),
            getLineWidth: d => (3 * zoomMultiplier) * getStationScale(d),

            updateTriggers: {
                getLineColor: [hoverInfo],
                getRadius: [currentYear, zoomMultiplier],
                getLineWidth: [currentYear, zoomMultiplier]
            }
        })
    ];

    const styles = getStyles(isMobile);

    return (
        <div style={styles.appContainer}>
            <style>
                {`
                @keyframes highlightFlash {
                    0% { background-color: #fde68a; border-color: #f59e0b; box-shadow: 0 0 15px rgba(245, 158, 11, 0.4); transform: scale(1.02); }
                    100% { background-color: #f9fafb; border-color: #e5e7eb; box-shadow: none; transform: scale(1); }
                }
                `}
            </style>

            <DeckGL
                viewState={viewState}
                onViewStateChange={({viewState}) => setViewState(viewState)}
                controller={true}
                layers={layers}
                onHover={info => setHoverInfo(info)}
                onClick={info => {
                    if (info.object && info.layer.id === 'stations') {
                        setSelectedStation(info.object);
                        if (isMobile) setIsMobilePanelOpen(true);
                    } else {
                        setSelectedStation(null);
                    }
                }}
                getCursor={({isHovering}) => (isHovering ? 'pointer' : 'grab')}
                pickingRadius={10}
            >
                <Map mapStyle={osmMapStyle} />
            </DeckGL>

            {isMobile && !isMobilePanelOpen ? (
                <button
                    style={styles.mobileToggleButton}
                    onClick={() => setIsMobilePanelOpen(true)}
                >
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="10"></circle>
                        <line x1="12" y1="16" x2="12" y2="12"></line>
                        <line x1="12" y1="8" x2="12.01" y2="8"></line>
                    </svg>
                    Map Info
                </button>
            ) : (
                <div style={styles.infoPanel}>
                    {isMobile && (
                        <button
                            style={styles.mobileCloseButton}
                            onClick={() => setIsMobilePanelOpen(false)}
                        >
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <line x1="18" y1="6" x2="6" y2="18"></line>
                                <line x1="6" y1="6" x2="18" y2="18"></line>
                            </svg>
                            Close
                        </button>
                    )}

                    <img src={logo} alt="RailGraph Logo" style={styles.logo} />
                    <p style={styles.subtitle}>Historical Chronology of Great Britain's Railways</p>
                    <div style={styles.wipNotice}>
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginRight: '8px' }}>
                            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
                            <line x1="12" y1="9" x2="12" y2="13"></line>
                            <line x1="12" y1="17" x2="12.01" y2="17"></line>
                        </svg>
                        Work in progress, data will improve and more counties will be added in the future.
                    </div>

                    <div style={styles.legend}>
                        <div style={styles.legendItem}>
                            <span style={{...styles.dot, backgroundColor: '#003366'}}/> Active Line
                        </div>
                        <div style={styles.legendItem}>
                            <span style={{...styles.dot, backgroundColor: '#787878'}}/> Closed / Dismantling
                        </div>
                        <div style={styles.legendItem}>
                            <span style={{...styles.stationDot}}/> Station
                        </div>
                    </div>

                    {hoverInfo?.object && !isMobile && (
                        <div style={styles.hoverTooltip}>
                            <strong>Hovering:</strong> {hoverInfo.object.name}
                        </div>
                    )}

                    {selectedStation && (
                        <div key={selectedStation.name} style={styles.selectedStationBox}>
                            <div style={styles.selectedStationHeader}>
                                <h3 style={styles.selectedStationTitle}>{selectedStation.name}</h3>
                                <button style={styles.closeButton} onClick={() => setSelectedStation(null)}>
                                    <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round">
                                        <line x1="18" y1="6" x2="6" y2="18"></line>
                                        <line x1="6" y1="6" x2="18" y2="18"></line>
                                    </svg>
                                </button>
                            </div>
                            <div style={styles.selectedStationBody}>
                                {getStationPeriods(selectedStation).length > 1 ? (
                                    getStationPeriods(selectedStation).map((period, index) => (
                                        <p key={index} style={styles.detailText}>
                                            <strong>Period {index + 1}:</strong> {period.opened} - {period.closed >= 2026 ? "Present" : period.closed}
                                        </p>
                                    ))
                                ) : (
                                    <>
                                        <p style={styles.detailText}><strong>Opened:</strong> {selectedStation.opened}</p>
                                        <p style={styles.detailText}><strong>Closed:</strong> {selectedStation.closed >= 2026 ? "Present" : selectedStation.closed}</p>
                                    </>
                                )}

                                {selectedStation.wikipedia && (
                                    <a href={selectedStation.wikipedia} target="_blank" rel="noopener noreferrer" style={styles.wikiLink}>
                                        Read more on Wikipedia ↗
                                    </a>
                                )}
                            </div>
                        </div>
                    )}

                    <div style={styles.disclaimer}>
                        <p><strong>Notes on Historical Accuracy:</strong></p>
                        <p>The paths of the railways are generated from crowdsourced OpenStreetMap data. Missing historical data may result in spatial anomalies. Highly specific temporal line detail (such as sidings) may not be represented. Lines currently appear fragmented where they connect to other lines outside of their county borders.</p>
                        <p>Lines are named after their most relevant Wikipedia article. Lines open and close based on the physical presence of track on the trackbed.</p>
                        <p>Stations open and close based on their active serving of passengers, not goods. Stations may be missing or misplaced due to lack of or inaccuracy of data.</p>
                        <p>Please consult the <a href="https://github.com/Alfie-sci/RailGraph" style={styles.link}>GitHub README</a> for documentation on data constraints and the graph-stitching methodology.</p>
                        <p><strong>If you notice any missing data, and would like it to be added, submit an issue on the <a href="https://github.com/Alfie-sci/RailGraph" style={styles.link}>GitHub</a> repository.</strong></p>
                    </div>
                </div>
            )}

            <div style={styles.timelinePanel}>
                <button
                    style={styles.playButton}
                    onClick={() => {
                        if (!isPlaying && currentYear >= 2026) {
                            setCurrentYear(1830);
                            yearRef.current = 1830;
                        }
                        setIsPlaying(!isPlaying);
                    }}
                >
                    {isPlaying ? (
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                            <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/>
                        </svg>
                    ) : currentYear >= 2026 ? (
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="1 4 1 10 7 10"></polyline>
                            <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path>
                        </svg>
                    ) : (
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                            <path d="M8 5v14l11-7z"/>
                        </svg>
                    )}
                </button>

                <div style={styles.sliderContainer}>
                    <input
                        type="range"
                        min="1830"
                        max="2026"
                        step="0.05"
                        value={currentYear}
                        onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            setCurrentYear(val);
                            yearRef.current = val;
                            setIsPlaying(false);
                        }}
                        style={styles.slider}
                    />

                    {!isMobile && (
                        <div style={styles.markersWrapper}>
                            {eraMarkers.map((marker) => {
                                const percent = ((marker.year - 1830) / (2026 - 1830)) * 100;
                                return (
                                    <div key={marker.year} style={{ ...styles.markerItem, left: `${percent}%` }}>
                                        <div style={styles.markerTick} />
                                        <div style={{
                                            ...styles.markerLabel,
                                            transform: percent === 0 ? 'translateX(0)' : 'translateX(-50%)'
                                        }}>
                                            {marker.label}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                <div style={styles.yearDisplay}>{Math.floor(currentYear)}</div>
            </div>
        </div>
    );
}

const getStyles = (isMobile) => ({
    appContainer: { width: '100vw', height: '100dvh', position: 'relative', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif' },

    mobileToggleButton: {
        position: 'absolute',
        top: '16px',
        left: '16px',
        zIndex: 10,
        padding: '10px 16px',
        backgroundColor: 'rgba(255, 255, 255, 0.95)',
        backdropFilter: 'blur(8px)',
        border: '1px solid rgba(0,0,0,0.1)',
        borderRadius: '24px',
        boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
        fontWeight: '600',
        color: '#111827',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        fontSize: '14px'
    },

    mobileCloseButton: {
        alignSelf: 'flex-end',
        background: 'none',
        border: 'none',
        fontSize: '14px',
        fontWeight: 'bold',
        cursor: 'pointer',
        color: '#6b7280',
        marginBottom: '12px',
        padding: '4px 8px',
        display: 'flex',
        alignItems: 'center',
        gap: '6px'
    },

    infoPanel: {
        position: 'absolute',
        top: isMobile ? '12px' : '24px',
        left: isMobile ? '12px' : '24px',
        right: isMobile ? '12px' : 'auto',
        width: isMobile ? 'auto' : '320px',
        maxHeight: isMobile ? '80dvh' : 'calc(100dvh - 140px)',
        overflowY: 'auto',
        backgroundColor: 'rgba(255, 255, 255, 0.95)',
        backdropFilter: 'blur(8px)',
        padding: isMobile ? '16px' : '24px',
        borderRadius: '12px',
        zIndex: 10,
        boxShadow: '0 4px 15px rgba(0,0,0,0.1)',
        border: '1px solid rgba(255,255,255,0.2)',
        display: 'flex',
        flexDirection: 'column'
    },

    logo: { height: isMobile ? '60px' : '100px', width: 'auto', marginBottom: '8px', display: 'block', alignSelf: 'flex-start' },
    legend: { display: 'flex', flexDirection: 'column', gap: isMobile ? '8px' : '12px', marginBottom: isMobile ? '16px' : '24px' },
    legendItem: { display: 'flex', alignItems: 'center', gap: '10px', fontSize: '14px', fontWeight: '500', color: '#374151' },
    dot: { width: '12px', height: '12px', borderRadius: '50%', display: 'inline-block' },
    stationDot: { width: '10px', height: '10px', borderRadius: '50%', border: '2px solid black', backgroundColor: 'white', display: 'inline-block' },
    hoverTooltip: { marginBottom: '16px', padding: '10px 12px', backgroundColor: '#f3f4f6', borderRadius: '6px', fontSize: '13px', color: '#111827', border: '1px solid #d1d5db', boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.05)' },
    subtitle: { fontSize: '14px', color: '#6b7280', marginTop: 0, marginBottom: '8px', padding: 0, lineHeight: '1.4' },

    wipNotice: { marginTop: 0, backgroundColor: '#fff7ed', color: '#c2410c', border: '1px solid #fdba74', padding: '10px 12px', borderRadius: '6px', fontSize: '12px', fontWeight: '600', marginBottom: isMobile ? '16px' : '24px', display: 'flex', alignItems: 'flex-start', lineHeight: '1.4' },

    selectedStationBox: {
        marginBottom: '16px',
        backgroundColor: '#f9fafb',
        border: '1px solid #e5e7eb',
        borderRadius: '8px',
        padding: '16px',
        animation: 'highlightFlash 0.7s ease-out'
    },

    selectedStationHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '8px' },
    selectedStationTitle: { fontSize: '16px', fontWeight: 'bold', margin: '0', color: '#111827' },
    closeButton: { background: 'none', border: 'none', fontSize: '16px', cursor: 'pointer', color: '#6b7280', padding: '0', lineHeight: '1', display: 'flex' },
    selectedStationBody: { display: 'flex', flexDirection: 'column', gap: '4px' },
    detailText: { margin: '0', fontSize: '13px', color: '#4b5563' },
    wikiLink: { marginTop: '8px', color: '#0056b3', textDecoration: 'none', fontWeight: '600', fontSize: '13px' },
    disclaimer: { marginTop: 'auto', paddingTop: '16px', borderTop: '1px solid #e5e7eb', fontSize: '11px', color: '#9ca3af', lineHeight: '1.5' },
    link: { color: '#6b7280', textDecoration: 'underline' },

    timelinePanel: {
        position: 'absolute',
        bottom: isMobile ? 'calc(16px + env(safe-area-inset-bottom))' : 'calc(40px + env(safe-area-inset-bottom))',
        left: '50%',
        transform: 'translateX(-50%)',
        width: isMobile ? 'calc(100% - 24px)' : '90%',
        maxWidth: '800px',
        backgroundColor: 'rgba(255, 255, 255, 0.9)',
        backdropFilter: 'blur(8px)',
        padding: isMobile ? '12px 16px' : '16px 24px',
        borderRadius: '16px',
        zIndex: 10,
        boxShadow: '0 4px 25px rgba(0,0,0,0.15)',
        border: '1px solid rgba(255,255,255,0.2)',
        display: 'flex',
        alignItems: 'center',
        gap: isMobile ? '12px' : '20px'
    },

    playButton: {
        width: isMobile ? '36px' : '48px',
        height: isMobile ? '36px' : '48px',
        display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: '#111827', color: 'white', border: 'none', borderRadius: '50%', cursor: 'pointer',
        transition: 'transform 0.1s ease', flexShrink: 0
    },

    yearDisplay: {
        fontSize: isMobile ? '20px' : '32px',
        fontWeight: '800', color: '#111827', fontVariantNumeric: 'tabular-nums',
        minWidth: isMobile ? '45px' : '80px',
        textAlign: 'right'
    },

    sliderContainer: { position: 'relative', flexGrow: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', paddingBottom: isMobile ? '0' : '24px', paddingTop: isMobile ? '0' : '10px' },
    slider: { width: '100%', cursor: 'pointer', accentColor: '#111827', margin: 0, zIndex: 2 },
    markersWrapper: { position: 'absolute', top: '25px', left: '10px', right: '10px', height: '20px', pointerEvents: 'none' },
    markerItem: { position: 'absolute', top: 0 },
    markerTick: { position: 'absolute', left: 0, transform: 'translateX(-50%)', width: '2px', height: '6px', backgroundColor: '#9ca3af' },

    markerLabel: { position: 'absolute', top: '10px', left: 0, fontSize: '11px', fontWeight: '600', color: '#6b7280', whiteSpace: 'nowrap' }
});