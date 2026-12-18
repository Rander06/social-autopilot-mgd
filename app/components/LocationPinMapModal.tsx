"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type * as LeafletNS from "leaflet";
import type { AdGeoLocationSelection } from "@/lib/types";

interface LocationPinMapModalProps {
  open: boolean;
  onClose: () => void;
  companyId: string;
  initialQuery?: string;
  initialLocation?: AdGeoLocationSelection | null;
  initialRadiusKm?: number;
  onConfirm: (selection: AdGeoLocationSelection) => void;
}

const DEFAULT_CENTER: [number, number] = [-15.7939, -47.8828]; // Brasília/Centro BR

function clampRadiusKm(raw: number): number {
  if (!Number.isFinite(raw)) return 10;
  return Math.max(1, Math.min(80, Math.round(raw)));
}

export function LocationPinMapModal({
  open,
  onClose,
  companyId,
  initialQuery = "",
  initialLocation,
  initialRadiusKm = 10,
  onConfirm,
}: LocationPinMapModalProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<LeafletNS.Map | null>(null);
  const markerRef = useRef<LeafletNS.Marker | null>(null);
  const circleRef = useRef<LeafletNS.Circle | null>(null);
  const leafletRef = useRef<typeof LeafletNS | null>(null);

  const [lat, setLat] = useState<number>(
    initialLocation?.latitude ?? DEFAULT_CENTER[0]
  );
  const [lng, setLng] = useState<number>(
    initialLocation?.longitude ?? DEFAULT_CENTER[1]
  );
  const [radiusKm, setRadiusKm] = useState<number>(
    clampRadiusKm(initialLocation?.radius_km ?? initialRadiusKm)
  );
  const [pinLabel, setPinLabel] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [searching, setSearching] = useState<boolean>(false);
  const [searchResults, setSearchResults] = useState<
    Array<{ label: string; lat: number; lng: number }>
  >([]);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Sincroniza estado inicial ao abrir o modal
  useEffect(() => {
    if (!open) return;
    const hasCoords =
      typeof initialLocation?.latitude === "number" &&
      typeof initialLocation?.longitude === "number";
    setLat(hasCoords ? (initialLocation!.latitude as number) : DEFAULT_CENTER[0]);
    setLng(hasCoords ? (initialLocation!.longitude as number) : DEFAULT_CENTER[1]);
    setRadiusKm(clampRadiusKm(initialLocation?.radius_km ?? initialRadiusKm));
    setPinLabel(
      initialLocation?.label
        ? initialLocation.label.replace(
            /^(?:País|Cidade|Bairro|Estado|CEP|Sub-região|📍\s*Pino Exato):\s*/i,
            ""
          )
        : ""
    );
    const cleanQuery = initialQuery.trim();
    setSearchQuery(cleanQuery && cleanQuery.toLowerCase() !== "brasil" ? cleanQuery : "");
    setSearchResults([]);
    setSearchError(null);

    if (!hasCoords && cleanQuery && cleanQuery.toLowerCase() !== "brasil") {
      void runAddressSearch(cleanQuery, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function runAddressSearch(queryText: string, autoPickFirst = false) {
    const q = queryText.trim();
    if (!q) return;
    setSearching(true);
    setSearchError(null);
    try {
      const found: Array<{ label: string; lat: number; lng: number }> = [];

      // 1) Tenta primeiro o endpoint interno (que já combina Meta + Nominatim)
      try {
        const res = await fetch("/api/ads", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "search_geo_locations",
            companyId,
            query: q,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          const locs = (data.locations || []) as AdGeoLocationSelection[];
          for (const item of locs) {
            if (
              typeof item.latitude === "number" &&
              typeof item.longitude === "number"
            ) {
              found.push({
                label: item.label.replace(/^📍\s*Pino Exato:\s*/i, ""),
                lat: item.latitude,
                lng: item.longitude,
              });
            }
          }
        }
      } catch {
        // segue para fallback Nominatim
      }

      // 2) Fallback direto no OpenStreetMap Nominatim caso não venham coordenadas
      if (found.length === 0) {
        const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=br&q=${encodeURIComponent(
          q
        )}`;
        const nomRes = await fetch(url);
        if (nomRes.ok) {
          const nomData = (await nomRes.json()) as Array<{
            display_name: string;
            lat: string;
            lon: string;
          }>;
          for (const row of nomData) {
            const rLat = Number(row.lat);
            const rLng = Number(row.lon);
            if (Number.isFinite(rLat) && Number.isFinite(rLng)) {
              found.push({
                label: row.display_name,
                lat: rLat,
                lng: rLng,
              });
            }
          }
        }
      }

      if (found.length === 0) {
        setSearchError(
          "Endereço não encontrado. Clique diretamente no mapa para soltar o pino."
        );
        setSearchResults([]);
        return;
      }

      if (autoPickFirst || found.length === 1) {
        const first = found[0];
        setLat(first.lat);
        setLng(first.lng);
        setPinLabel(first.label);
        setSearchResults(found.length > 1 ? found : []);
        if (mapInstanceRef.current) {
          mapInstanceRef.current.setView([first.lat, first.lng], 12);
        }
      } else {
        setSearchResults(found);
      }
    } catch {
      setSearchError("Erro ao buscar endereço. Clique no mapa para marcar o pino.");
    } finally {
      setSearching(false);
    }
  }

  // Inicializa o mapa Leaflet ao abrir
  useEffect(() => {
    if (!open || !mapContainerRef.current) return;
    let cancelled = false;

    void (async () => {
      const L = await import("leaflet");
      if (cancelled || !mapContainerRef.current) return;
      leafletRef.current = L;

      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }

      const initialZoom =
        typeof initialLocation?.latitude === "number" ? 12 : 4;
      const map = L.map(mapContainerRef.current, {
        center: [lat, lng],
        zoom: initialZoom,
      });

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap",
        maxZoom: 19,
      }).addTo(map);

      const pinIcon = L.divIcon({
        className: "pilotflow-map-pin",
        html: `<div style="width:28px;height:36px;transform:translate(-14px,-34px);display:flex;align-items:center;justify-content:center;">
          <svg viewBox="0 0 24 32" width="28" height="36" xmlns="http://www.w3.org/2000/svg">
            <path d="M12 0C5.37 0 0 5.37 0 12c0 8.25 12 20 12 20s12-11.75 12-20C24 5.37 18.63 0 12 0z" fill="#4f46e5" stroke="#ffffff" stroke-width="2"/>
            <circle cx="12" cy="11.5" r="4.5" fill="#ffffff"/>
          </svg>
        </div>`,
        iconSize: [28, 36],
        iconAnchor: [14, 34],
      });

      const marker = L.marker([lat, lng], {
        draggable: true,
        icon: pinIcon,
      }).addTo(map);

      const circle = L.circle([lat, lng], {
        radius: radiusKm * 1000,
        color: "#4f46e5",
        weight: 2,
        fillColor: "#6366f1",
        fillOpacity: 0.18,
      }).addTo(map);

      marker.on("dragend", () => {
        const pos = marker.getLatLng();
        setLat(pos.lat);
        setLng(pos.lng);
        setPinLabel("");
      });

      map.on("click", (e: LeafletNS.LeafletMouseEvent) => {
        setLat(e.latlng.lat);
        setLng(e.latlng.lng);
        setPinLabel("");
      });

      mapInstanceRef.current = map;
      markerRef.current = marker;
      circleRef.current = circle;

      setTimeout(() => {
        map.invalidateSize();
      }, 120);
    })();

    return () => {
      cancelled = true;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
      markerRef.current = null;
      circleRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Atualiza pino e círculo azul quando lat, lng ou radiusKm mudam
  useEffect(() => {
    const map = mapInstanceRef.current;
    const marker = markerRef.current;
    const circle = circleRef.current;
    if (!map || !marker || !circle) return;

    marker.setLatLng([lat, lng]);
    circle.setLatLng([lat, lng]);
    circle.setRadius(radiusKm * 1000);

    try {
      const bounds = circle.getBounds();
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [32, 32], maxZoom: 14 });
      }
    } catch {
      map.panTo([lat, lng]);
    }
  }, [lat, lng, radiusKm]);

  if (!open) return null;

  const shortCoords = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  const displayName = pinLabel.trim() || `Pino no mapa (${shortCoords})`;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              Marcar Pino no Mapa (igual ao Gerenciador da Meta)
            </h3>
            <p className="text-[11px] text-slate-500">
              Busque um endereço ou clique/arraste o pino no mapa e ajuste o raio em km.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100"
          >
            Fechar
          </button>
        </div>

        <div className="space-y-3 overflow-y-auto p-4">
          <div className="flex flex-wrap gap-2">
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void runAddressSearch(searchQuery, true);
                }
              }}
              placeholder="Buscar cidade, bairro, rua ou CEP (ex: Av. Paulista, São Paulo ou Uberaba)"
              className="min-w-[220px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-500"
            />
            <button
              type="button"
              disabled={searching || !searchQuery.trim()}
              onClick={() => void runAddressSearch(searchQuery, true)}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {searching ? "Buscando..." : "Ir para endereço"}
            </button>
          </div>

          {searchError && (
            <p className="text-[11px] font-semibold text-amber-700">
              {searchError}
            </p>
          )}

          {searchResults.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              {searchResults.map((item, idx) => (
                <button
                  key={`${item.lat}-${item.lng}-${idx}`}
                  type="button"
                  onClick={() => {
                    setLat(item.lat);
                    setLng(item.lng);
                    setPinLabel(item.label);
                    setSearchResults([]);
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-semibold text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-800"
                >
                  📍 {item.label.slice(0, 55)}
                  {item.label.length > 55 ? "..." : ""}
                </button>
              ))}
            </div>
          )}

          <div
            ref={mapContainerRef}
            className="h-[340px] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
          />

          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-[1fr_240px]">
            <div className="space-y-1">
              <p className="text-[11px] font-extrabold text-slate-800">
                📍 {displayName}
              </p>
              <p className="font-mono text-[10px] text-slate-500">
                Coordenadas: {shortCoords} • Raio de entrega: {radiusKm} km
              </p>
            </div>
            <div>
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
                <span>Raio do pino (km)</span>
                <span className="text-indigo-700">{radiusKm} km</span>
              </div>
              <div className="mt-1 flex items-center gap-2">
                <input
                  type="range"
                  min={1}
                  max={80}
                  value={radiusKm}
                  onChange={(e) => setRadiusKm(clampRadiusKm(Number(e.target.value)))}
                  className="w-full accent-indigo-600"
                />
                <input
                  type="number"
                  min={1}
                  max={80}
                  value={radiusKm}
                  onChange={(e) => setRadiusKm(clampRadiusKm(Number(e.target.value)))}
                  className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 text-center text-xs font-bold"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm({
                label: `📍 Pino Exato: ${displayName}`,
                type: "custom_pin",
                latitude: Number(lat.toFixed(6)),
                longitude: Number(lng.toFixed(6)),
                radius_km: radiusKm,
              });
              onClose();
            }}
            className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-indigo-700"
          >
            Aplicar pino do mapa ({radiusKm} km)
          </button>
        </div>
      </div>
    </div>
  );
}
