from rest_framework.views import APIView
from rest_framework.response import Response
from .hos_engine import plan_trip
import math, requests

# Fallback coordinates for common US cities
CITY_COORDS = {
    "chicago": (41.8781, -87.6298), "chicago, il": (41.8781, -87.6298),
    "dallas": (32.7767, -96.7970), "dallas, tx": (32.7767, -96.7970),
    "los angeles": (34.0522, -118.2437), "la": (34.0522, -118.2437),
    "los angeles, ca": (34.0522, -118.2437),
    "new york": (40.7128, -74.0060), "new york, ny": (40.7128, -74.0060), "nyc": (40.7128, -74.0060),
    "houston": (29.7604, -95.3698), "houston, tx": (29.7604, -95.3698),
    "phoenix": (33.4484, -112.0740), "phoenix, az": (33.4484, -112.0740),
    "philadelphia": (39.9526, -75.1652), "philly": (39.9526, -75.1652),
    "san antonio": (29.4241, -98.4936), "san antonio, tx": (29.4241, -98.4936),
    "san diego": (32.7157, -117.1611), "san diego, ca": (32.7157, -117.1611),
    "san jose": (37.3382, -121.8863), "san jose, ca": (37.3382, -121.8863),
    "san francisco": (37.7749, -122.4194), "sf": (37.7749, -122.4194), "san francisco, ca": (37.7749, -122.4194),
    "seattle": (47.6062, -122.3321), "seattle, wa": (47.6062, -122.3321),
    "denver": (39.7392, -104.9903), "denver, co": (39.7392, -104.9903),
    "boston": (42.3601, -71.0589), "boston, ma": (42.3601, -71.0589),
    "atlanta": (33.7490, -84.3880), "atlanta, ga": (33.7490, -84.3880),
    "miami": (25.7617, -80.1918), "miami, fl": (25.7617, -80.1918),
    "minneapolis": (44.9778, -93.2650), "minneapolis, mn": (44.9778, -93.2650),
    "detroit": (42.3314, -83.0458), "detroit, mi": (42.3314, -83.0458),
    "portland": (45.5051, -122.6750), "portland, or": (45.5051, -122.6750),
    "las vegas": (36.1699, -115.1398), "las vegas, nv": (36.1699, -115.1398),
    "memphis": (35.1495, -90.0490), "memphis, tn": (35.1495, -90.0490),
    "nashville": (36.1627, -86.7816), "nashville, tn": (36.1627, -86.7816),
    "kansas city": (39.0997, -94.5786), "kansas city, mo": (39.0997, -94.5786),
    "columbus": (39.9612, -82.9988), "columbus, oh": (39.9612, -82.9988),
    "indianapolis": (39.7684, -86.1581), "indianapolis, in": (39.7684, -86.1581),
    "charlotte": (35.2271, -80.8431), "charlotte, nc": (35.2271, -80.8431),
    "el paso": (31.7619, -106.4850), "el paso, tx": (31.7619, -106.4850),
    "austin": (30.2672, -97.7431), "austin, tx": (30.2672, -97.7431),
    "jacksonville": (30.3322, -81.6557), "jacksonville, fl": (30.3322, -81.6557),
    "fort worth": (32.7555, -97.3308), "fort worth, tx": (32.7555, -97.3308),
    "san bernardino": (34.1083, -117.2898),
    "salt lake city": (40.7608, -111.8910), "salt lake city, ut": (40.7608, -111.8910),
    "tulsa": (36.1540, -95.9928), "tulsa, ok": (36.1540, -95.9928),
    "oklahoma city": (35.4676, -97.5164), "oklahoma city, ok": (35.4676, -97.5164),
    "albuquerque": (35.0844, -106.6504), "albuquerque, nm": (35.0844, -106.6504),
    "tucson": (32.2226, -110.9747), "tucson, az": (32.2226, -110.9747),
    "fresno": (36.7378, -119.7871), "fresno, ca": (36.7378, -119.7871),
    "sacramento": (38.5816, -121.4944), "sacramento, ca": (38.5816, -121.4944),
    "st. louis": (38.6270, -90.1994), "st louis": (38.6270, -90.1994), "st. louis, mo": (38.6270, -90.1994),
    "baltimore": (39.2904, -76.6122), "baltimore, md": (39.2904, -76.6122),
    "richmond": (37.5407, -77.4360), "richmond, va": (37.5407, -77.4360),
    "cincinnati": (39.1031, -84.5120), "cincinnati, oh": (39.1031, -84.5120),
    "pittsburgh": (40.4406, -79.9959), "pittsburgh, pa": (40.4406, -79.9959),
    "milwaukee": (43.0389, -87.9065), "milwaukee, wi": (43.0389, -87.9065),
    "new orleans": (29.9511, -90.0715), "new orleans, la": (29.9511, -90.0715),
    "cleveland": (41.4993, -81.6944), "cleveland, oh": (41.4993, -81.6944),
    "raleigh": (35.7796, -78.6382), "raleigh, nc": (35.7796, -78.6382),
    "tampa": (27.9506, -82.4572), "tampa, fl": (27.9506, -82.4572),
    "orlando": (28.5383, -81.3792), "orlando, fl": (28.5383, -81.3792),
}

def geocode(location):
    key = location.strip().lower()
    if key in CITY_COORDS:
        return CITY_COORDS[key]
    # Try Nominatim as fallback
    try:
        r = requests.get(
            "https://nominatim.openstreetmap.org/search",
            params={"q": location, "format": "json", "limit": 1},
            headers={"User-Agent": "ELD-Planner/1.0"},
            timeout=4
        )
        data = r.json()
        if data:
            return float(data[0]["lat"]), float(data[0]["lon"])
    except Exception:
        pass
    return None, None

def haversine_miles(lat1, lon1, lat2, lon2):
    R = 3958.8
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp/2)**2 + math.cos(p1)*math.cos(p2)*math.sin(dl/2)**2
    return 2 * R * math.atan2(math.sqrt(a), math.sqrt(1 - a))


class TripPlanView(APIView):
    def post(self, request):
        data = request.data
        origin  = data.get("current_location", "").strip()
        pickup  = data.get("pickup_location", "").strip()
        dropoff = data.get("dropoff_location", "").strip()
        cycle   = float(data.get("cycle_hours_used", 0) or 0)

        if not all([origin, pickup, dropoff]):
            return Response({"error": "All three location fields are required."}, status=400)

        o_lat, o_lon = geocode(origin)
        p_lat, p_lon = geocode(pickup)
        d_lat, d_lon = geocode(dropoff)

        # If any location not found, tell user clearly
        unresolved = []
        if not o_lat: unresolved.append(f'"{origin}"')
        if not p_lat: unresolved.append(f'"{pickup}"')
        if not d_lat: unresolved.append(f'"{dropoff}"')

        if unresolved:
            return Response({
                "error": f"Could not find location(s): {', '.join(unresolved)}. "
                         f"Try adding the state, e.g. 'Chicago, IL' or 'Los Angeles, CA'."
            }, status=400)

        miles_to_pickup     = haversine_miles(o_lat, o_lon, p_lat, p_lon)
        miles_to_dropoff    = haversine_miles(p_lat, p_lon, d_lat, d_lon)
        total_miles         = miles_to_pickup + miles_to_dropoff

        result = plan_trip(
            origin=origin, pickup=pickup, dropoff=dropoff,
            total_miles=total_miles, cycle_hours_used=cycle,
        )

        result["coords"] = {
            "origin":  {"lat": o_lat, "lon": o_lon, "name": origin},
            "pickup":  {"lat": p_lat, "lon": p_lon, "name": pickup},
            "dropoff": {"lat": d_lat, "lon": d_lon, "name": dropoff},
        }
        result["input"] = {
            "origin": origin, "pickup": pickup, "dropoff": dropoff,
            "cycle_hours_used": cycle,
            "miles_to_pickup": round(miles_to_pickup),
            "miles_pickup_to_dropoff": round(miles_to_dropoff),
        }
        return Response(result)