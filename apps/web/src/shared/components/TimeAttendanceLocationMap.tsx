import { useEffect, useRef, useState } from 'react';

import MapView, {
  Marker,
  NavigationControl,
  type MapRef
} from 'react-map-gl/maplibre';

import 'maplibre-gl/dist/maplibre-gl.css';

import {
  locationMarkerColour,
  locationStatusLabel,
  type LocationReviewRow
} from '../utils/timeLocationReview';

interface Props {
  rows: LocationReviewRow[];
  styleUrl: string;
  selected: string | null;
  onSelect: (id: string) => void;
}

export default function TimeAttendanceLocationMap({
  rows,
  styleUrl,
  selected,
  onSelect
}: Props) {

  const map = useRef<MapRef>(null);

  const selectedLocation = rows.find(
    row => row.punchId === selected
  )?.evidence?.location;

  const selectedLat = selectedLocation?.lat;
  const selectedLng = selectedLocation?.lng;

  useEffect(() => {

    if (
      selected === null ||
      typeof selectedLat !== 'number' ||
      typeof selectedLng !== 'number' ||
      !Number.isFinite(selectedLat) ||
      !Number.isFinite(selectedLng) ||
      !map.current
    ) {
      return;
    }

    map.current.flyTo({
      center: [selectedLng, selectedLat],
      zoom: 16,
      duration: 0
    });

  }, [selected, selectedLat, selectedLng]);

  const [mapError,setMapError] =
    useState(false);

  const points = rows.filter(
    row => row.evidence !== null
  );

  const first = points[0]?.evidence?.location;

  if (!first) {

    return (
      <div className="alert alert-light border mb-3">
        No recorded location markers for this selection.
      </div>
    );
  }

  function fitLocations() {

    if (!map.current) return;

    const coordinates = points.map(
      row => row.evidence!.location
    );

    if (coordinates.length === 1) {

      map.current.flyTo({
        center:[
          coordinates[0].lng,
          coordinates[0].lat
        ],
        zoom:14,
        duration:0
      });

      return;
    }

    const west = Math.min(
      ...coordinates.map(point => point.lng)
    );

    const east = Math.max(
      ...coordinates.map(point => point.lng)
    );

    const south = Math.min(
      ...coordinates.map(point => point.lat)
    );

    const north = Math.max(
      ...coordinates.map(point => point.lat)
    );

    map.current.fitBounds(
      [[west,south],[east,north]],
      {
        padding:55,
        maxZoom:15,
        duration:0
      }
    );
  }

  return (
    <div className="mb-4">

      {mapError && (
        <div className="alert alert-warning">
          Map tiles could not be loaded.
          The attendance location list remains available below.
        </div>
      )}

      <div
        className="border rounded-3 overflow-hidden"
        style={{height:380}}
      >
        <MapView
          ref={map}
          initialViewState={{
            longitude:first.lng,
            latitude:first.lat,
            zoom:13
          }}
          mapStyle={styleUrl}
          style={{width:'100%',height:'100%'}}
          onLoad={fitLocations}
          onError={() => setMapError(true)}
        >

          <NavigationControl position="top-right" />

          {points.map(row => {

            const position = row.evidence!.location;

            return (
              <Marker
                key={row.punchId}
                latitude={position.lat}
                longitude={position.lng}
                anchor="center"
              >
                <button
                  type="button"
                  title={
                    row.employeeName + ' - ' +
                    locationStatusLabel(row)
                  }
                  aria-label={
                    'View attendance location for ' +
                    row.employeeName
                  }
                  onClick={() => onSelect(row.punchId)}
                  style={{
                    width:selected === row.punchId ? 27 : 20,
                    height:selected === row.punchId ? 27 : 20,
                    borderRadius:'50%',
                    background:locationMarkerColour(row),
                    border:'3px solid white',
                    boxShadow:'0 1px 6px rgba(0,0,0,0.4)',
                    cursor:'pointer'
                  }}
                />
              </Marker>
            );
          })}

        </MapView>
      </div>

      <div className="d-flex flex-wrap gap-3 mt-3 small">
        <span className="text-success">? Inside geofence</span>
        <span className="text-danger">? Outside / unapproved</span>
        <span className="text-warning">? Uncertain</span>
        <span className="text-secondary">? Other</span>
      </div>
    </div>
  );
}
