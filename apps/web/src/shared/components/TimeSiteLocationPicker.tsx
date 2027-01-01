import { resolveTimeMapStyle } from '../utils/timeMapStyle';
import {
  assessSiteDeviceAccuracy,
  preferEnglishMapLabel,
  describeSiteLookupFailure,
} from '../utils/timeSiteLocationQuality';
import type {
  SiteAddressRequest,
  SiteAddressResult,
} from '../utils/timeSiteGeocoding';

import { useEffect, useRef, useState } from 'react';

import MapView, {
  Layer,
  Marker,
  NavigationControl,
  Source,
  type MapRef,
} from 'react-map-gl/maplibre';

import circle from '@turf/circle';

import 'maplibre-gl/dist/maplibre-gl.css';

import {
  parseSiteCoordinates,
  parseSiteRadius,
  siteCoordinatePair,
  type SiteCoordinates,
} from '../utils/timeSiteCoordinates';

interface Props {
  latitude: string;
  longitude: string;
  radiusM: string;
  disabled?: boolean;
  address: string;
  onSelect: (
    point: SiteCoordinates,
    address?: string
  ) => void;
  onResolvedAddress: (
    point: SiteCoordinates,
    address: string
  ) => void;
  onLookup: (
    request: SiteAddressRequest
  ) => Promise<SiteAddressResult[]>;
  onRadiusChange: (value: string) => void;
}

export default function TimeSiteLocationPicker({
  latitude,
  longitude,
  radiusM,
  disabled = false,
  address,
  onSelect,
  onResolvedAddress,
  onLookup,
  onRadiusChange,
}: Props) {
  const mapRef = useRef<MapRef>(null);
  const requestId = useRef(0);

  const [ready, setReady] = useState(false);
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] =
    useState<SiteAddressResult[]>([]);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [mapError, setMapError] = useState(false);

  const point = parseSiteCoordinates(
    latitude,
    longitude
  );

  const radius = parseSiteRadius(radiusM);

  const selectedLat = point?.lat;
  const selectedLng = point?.lng;

  const mapStyle = resolveTimeMapStyle(
    import.meta.env.VITE_MAP_STYLE_URL,
    import.meta.env.DEV === true,
    typeof window !== 'undefined'
      ? window.location.hostname
      : ''
  );

  useEffect(() => {
    requestId.current++;
    setLocating(false);
    setLookupBusy(false);
    setResults([]);

    return () => {
      requestId.current++;
    };
  }, [disabled]);

  useEffect(() => {
    if (
      !ready ||
      selectedLat === undefined ||
      selectedLng === undefined
    ) {
      return;
    }

    mapRef.current?.easeTo({
      center: [selectedLng, selectedLat],
      zoom: Math.max(
        mapRef.current.getZoom(),
        14
      ),
      duration: 300,
    });
  }, [ready, selectedLat, selectedLng]);


  async function resolveAddress(
    selected: SiteCoordinates,
    currentRequest: number,
    prefix = 'Location selected.'
  ) {
    setLookupBusy(true);

    setMessage(
      prefix + ' Looking up the estimated address...'
    );

    try {
      const matches = await onLookup({
        action: 'reverse',
        lat: selected.lat,
        lng: selected.lng,
      });

      if (requestId.current !== currentRequest) {
        return;
      }

      if (!matches.length) {
        setMessage(
          prefix +
          ' No mapped address found. Enter the address manually.'
        );
        return;
      }

      onResolvedAddress(
        selected,
        matches[0].address
      );

      setMessage(
        prefix +
        ' Estimated address retrieved. Confirm or edit it before saving.'
      );

    } catch (error) {
      if (requestId.current !== currentRequest) {
        return;
      }

      setMessage(
        prefix +
        ' ' +
        describeSiteLookupFailure(error) +
        ' You can also enter the address manually.'
      );

    } finally {
      if (requestId.current === currentRequest) {
        setLookupBusy(false);
      }
    }
  }

  function selectPoint(
    lat: number,
    lng: number,
    selectedAddress = '',
    prefix = 'Location selected.'
  ) {
    if (disabled) return;

    const selected = parseSiteCoordinates(
      String(lat),
      String(lng)
    );

    if (!selected) return;

    const currentRequest = ++requestId.current;

    setLocating(false);
    setLookupBusy(false);
    setResults([]);

    // Clear the previous address when the point changes.
    onSelect(selected, selectedAddress);

    if (selectedAddress) {
      setMessage(
        'Address selected. Confirm the marker and geofence.'
      );
      return;
    }

    void resolveAddress(
      selected,
      currentRequest,
      prefix
    );
  }

  async function searchAddress() {
    if (disabled || locating || lookupBusy) {
      return;
    }

    const value = query.trim();

    if (value.length < 3 || value.length > 200) {
      setMessage(
        'Enter an address or place name between 3 and 200 characters.'
      );
      return;
    }

    const currentRequest = ++requestId.current;

    setLookupBusy(true);
    setResults([]);
    setMessage('Searching for matching addresses...');

    try {
      const matches = await onLookup({
        action: 'search',
        query: value,
      });

      if (requestId.current !== currentRequest) {
        return;
      }

      setResults(matches);

      setMessage(
        matches.length
          ? 'Select the correct location from the results.'
          : 'No matching locations. Refine your search.'
      );

    } catch (error) {
      if (requestId.current !== currentRequest) {
        return;
      }

      setMessage(
        describeSiteLookupFailure(error) +
        ' Alternatively, select a point on the map.'
      );

    } finally {
      if (requestId.current === currentRequest) {
        setLookupBusy(false);
      }
    }
  }

  function retryAddress() {
    if (!point || disabled || locating || lookupBusy) {
      return;
    }

    const currentRequest = ++requestId.current;

    void resolveAddress(point, currentRequest);
  }

  function useCurrentLocation() {
    if (disabled || locating) return;

    if (!navigator.geolocation) {
      setMessage(
        'Location detection is unavailable on this device.'
      );
      return;
    }

    const currentRequest = ++requestId.current;

    setLookupBusy(false);
    setResults([]);
    setLocating(true);
    setMessage('Detecting your location...');

    try {
      navigator.geolocation.getCurrentPosition(
        position => {
          if (requestId.current !== currentRequest) {
            return;
          }

          setLocating(false);

          const selected = parseSiteCoordinates(
            String(position.coords.latitude),
            String(position.coords.longitude)
          );

          if (!selected) {
            setMessage('Invalid device location received.');
            return;
          }

          const accuracy = position.coords.accuracy;

          const quality = assessSiteDeviceAccuracy(
            accuracy,
            radius
          );

          if (!quality.accepted) {

            const reported = Number.isFinite(accuracy)
              ? Math.round(accuracy).toLocaleString('en-ZA') + ' metres'
              : 'unknown';

            setMessage(
              'Device location accuracy is too poor (' +
              reported +
              '). Maximum for automatic selection: ' +
              quality.maximumAccuracyM +
              ' metres. Search for the work address or select the correct point on the map. Previous selection has not changed.'
            );

            return;
          }

          const prefix = Number.isFinite(accuracy)
            ? 'Location detected. Estimated accuracy: ' +
              Math.round(accuracy) +
              ' metres.'
            : 'Location detected.';

          selectPoint(
            selected.lat,
            selected.lng,
            '',
            prefix
          );
        },
        error => {
          if (requestId.current !== currentRequest) {
            return;
          }

          setLocating(false);

          if (error.code === 1) {

            setMessage(
              'Location permission was denied. Allow location access in your browser settings and retry.'
            );

          } else if (error.code === 2) {

            setMessage(
              'Your device could not determine its location. Enable device location services, try a GPS-enabled device, or select a work address manually.'
            );

          } else if (error.code === 3) {

            setMessage(
              'Location detection timed out after 30 seconds. Retry or search for the work address.'
            );

          } else {

            setMessage(
              'Unable to detect your location. Select the correct work location on the map or retry.'
            );
          }
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 30000,
        }
      );

    } catch {
      setLocating(false);

      setMessage(
        'Location detection failed. Select a point on the map.'
      );
    }
  }

  const boundary =
    point && radius !== null
      ? circle(
          siteCoordinatePair(point),
          radius / 1000,
          {
            steps: 64,
            units: 'kilometers',
          }
        )
      : null;

  return (
    <section
      style={{
        gridColumn: '1 / -1',
        display: 'grid',
        gap: 12,
      }}
    >
      <strong>Work site location</strong>

      <div style={{ fontSize: 13, color: '#667085' }}>
        Select the work site on the map, drag the marker
        or use your current device location.
      </div>


      <label style={{ display: 'grid', gap: 6 }}>
        Search for a work location

        <div
          style={{
            display: 'flex',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <input
            type="search"
            className="form-control"
            style={{ flex: '1 1 220px' }}
            value={query}
            maxLength={200}
            placeholder="Enter a street address or place"
            disabled={disabled || locating || lookupBusy}
            onChange={event => {
              setQuery(event.target.value);
              setResults([]);
            }}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void searchAddress();
              }
            }}
          />

          <button
            type="button"
            className="btn btn-primary"
            disabled={
              disabled ||
              locating ||
              lookupBusy ||
              query.trim().length < 3
            }
            onClick={() => void searchAddress()}
          >
            Search address
          </button>
        </div>
      </label>

      {message && (
        <div
          role="status"
          aria-live="polite"
          style={{ fontSize: 13 }}
        >
          {message}
        </div>
      )}

      {results.length > 0 && (
        <div
          style={{
            border: '1px solid #d0d5dd',
            borderRadius: 8,
            overflow: 'hidden',
          }}
        >
          {results.map((result, index) => (
            <button
              key={index}
              type="button"
              className="btn btn-light text-start"
              disabled={disabled}
              style={{
                width: '100%',
                whiteSpace: 'normal',
                padding: 12,
              }}
              onClick={() =>
                selectPoint(
                  result.lat,
                  result.lng,
                  result.address
                )
              }
            >
              {result.address}
            </button>
          ))}

          <div
            style={{
              padding: 8,
              fontSize: 12,
            }}
          >
            Address data:
            {' '}
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noreferrer"
            >
              OpenStreetMap contributors
            </a>
          </div>
        </div>
      )}

      <div>
        <button
          type="button"
          className="btn btn-outline-primary"
          disabled={disabled || locating}
          onClick={useCurrentLocation}
        >
          {locating
            ? 'Detecting location...'
            : 'Use my current location'}
        </button>
      </div>

      {mapStyle ? (
        <div
          style={{
            height: 360,
            width: '100%',
            overflow: 'hidden',
            border: '1px solid #d0d5dd',
            borderRadius: 8,
          }}
        >
          <MapView
            ref={mapRef}
            initialViewState={{
              longitude: point?.lng ?? 25,
              latitude: point?.lat ?? -29,
              zoom: point ? 14 : 4.5,
            }}
            mapStyle={mapStyle}
            renderWorldCopies={false}
            style={{
              width: '100%',
              height: '100%',
            }}
            onLoad={() => {

              const map = mapRef.current?.getMap();

              if (map) {

                for (const layer of map.getStyle()?.layers ?? []) {

                  if (layer.type !== 'symbol') {
                    continue;
                  }

                  const original = layer.layout?.['text-field'];

                  if (original === undefined) {
                    continue;
                  }

                  const preferred = preferEnglishMapLabel(
                    original
                  );

                  if (
                    JSON.stringify(preferred) ===
                    JSON.stringify(original)
                  ) {
                    continue;
                  }

                  try {

                    map.setLayoutProperty(
                      layer.id,
                      'text-field',
                      preferred
                    );

                  } catch {
                    // An unsupported label expression must
                    // not prevent the map from loading.
                  }
                }
              }

              setReady(true);
              setMapError(false);
            }}
            onError={() => setMapError(true)}
            onClick={event => {
              selectPoint(
                event.lngLat.lat,
                event.lngLat.lng
              );
            }}
          >
            <NavigationControl position="top-right" />

            {boundary && (
              <Source
                id="site-geofence"
                type="geojson"
                data={boundary}
              >
                <Layer
                  id="site-geofence-fill"
                  type="fill"
                  paint={{
                    'fill-color': '#198754',
                    'fill-opacity': 0.15,
                  }}
                />

                <Layer
                  id="site-geofence-outline"
                  type="line"
                  paint={{
                    'line-color': '#198754',
                    'line-width': 2,
                  }}
                />
              </Source>
            )}

            {point && (
              <Marker
                longitude={point.lng}
                latitude={point.lat}
                draggable={!disabled}
                onDragEnd={event => {
                  selectPoint(
                    event.lngLat.lat,
                    event.lngLat.lng
                  );
                }}
              />
            )}
          </MapView>
        </div>
      ) : (
        <div className="alert alert-info">
          A production map provider must be configured
          before interactive mapping is available.
        </div>
      )}

      {mapError && (
        <div className="alert alert-warning">
          Some map resources could not be loaded.
          Check your internet connection.
        </div>
      )}

      <div
        style={{
          padding: 12,
          borderRadius: 8,
          background: '#f8f9fa',
        }}
      >
        <strong>
          {point
            ? 'Location selected'
            : 'No location selected'}
        </strong>

        <div style={{ fontSize: 13 }}>
          {point
            ? 'The selected coordinates will be saved automatically.'
            : 'Choose a work location before saving the site.'}
        </div>
      </div>

      <label style={{ display: 'grid', gap: 6 }}>
        Geofence radius (metres)

        <input
          className="form-control"
          type="number"
          min={50}
          max={1000}
          step={1}
          required
          value={radiusM}
          disabled={disabled}
          onChange={event =>
            onRadiusChange(event.target.value)
          }
        />
      </label>

      <input
        type="range"
        min={50}
        max={1000}
        step={1}
        aria-label="Geofence radius"
        value={radius ?? 150}
        disabled={disabled}
        onChange={event =>
          onRadiusChange(event.target.value)
        }
      />

      <div style={{ fontSize: 13, color: '#667085' }}>
        Allowed geofence radius: 50 to 1000 metres.
      </div>

      {point && (
        <div style={{ display: 'grid', gap: 8 }}>
          <div style={{ fontSize: 13 }}>
            <strong>Selected address:</strong>
            {' '}
            {address || 'Address not yet confirmed'}
          </div>

          {!address.trim() && (
            <div>
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm"
                disabled={disabled || locating || lookupBusy}
                onClick={retryAddress}
              >
                Look up selected address
              </button>
            </div>
          )}
        </div>
      )}


    </section>
  );
}
