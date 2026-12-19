"""
SARATHI EXIF Metadata & Geolocation Service
Extracts EXIF GPS coordinates, timestamp, and device metadata from citizen-uploaded photos
and maps them to official Pune Municipal Corporation (PMC) Wards & Prabhags.
"""

import math
import io
from typing import Dict, Any, Tuple
from pathlib import Path
from PIL import Image
from PIL.ExifTags import TAGS, GPSTAGS
import urllib.request
import json

# Official PMC Ward Centers (Latitude, Longitude, Ward ID, Default Prabhag ID)
PMC_WARD_CENTERS = [
    {
        "ward_name": "Hadapsar - Manjari",
        "ward_id": "8",
        "default_neighborhood": "Manjari Budruk",
        "default_prabhag_id": "20",
        "lat": 18.5089,
        "lon": 73.9260,
        "keywords": ["manjari", "hadapsar", "magarpatta", "mundhwa", "fursungi", "sadesataranali", "malwadi"]
    },
    {
        "ward_name": "Aundh - Baner",
        "ward_id": "2",
        "default_neighborhood": "Baner",
        "default_prabhag_id": "8",
        "lat": 18.5580,
        "lon": 73.8070,
        "keywords": ["aundh", "baner", "balewadi", "pashan", "someshwarwadi", "bopodi"]
    },
    {
        "ward_name": "Kothrud - Bavdhan",
        "ward_id": "20",
        "default_neighborhood": "Kothrud",
        "default_prabhag_id": "10",
        "lat": 18.5074,
        "lon": 73.8077,
        "keywords": ["kothrud", "bavdhan", "paud road", "mayur colony", "ideal colony", "vanaz", "chandani chowk"]
    },
    {
        "ward_name": "Shivajinagar - Ghole Road",
        "ward_id": "7",
        "default_neighborhood": "Shivajinagar",
        "default_prabhag_id": "13",
        "lat": 18.5314,
        "lon": 73.8446,
        "keywords": ["shivajinagar", "ghole road", "fc road", "jm road", "model colony", "wakdewadi"]
    },
    {
        "ward_name": "Warje - Karvenagar",
        "ward_id": "14",
        "default_neighborhood": "Karvenagar",
        "default_prabhag_id": "31",
        "lat": 18.4850,
        "lon": 73.8000,
        "keywords": ["warje", "karvenagar", "karve nagar", "hingne", "popular nagar"]
    },
    {
        "ward_name": "Kasba Peth",
        "ward_id": "3",
        "default_neighborhood": "Kasba Peth",
        "default_prabhag_id": "15",
        "lat": 18.5158,
        "lon": 73.8560,
        "keywords": ["kasba", "shaniwar peth", "budhwar peth", "raviwar peth", "sadashiv peth", "narayan peth"]
    },
    {
        "ward_name": "Dhole Patil Road",
        "ward_id": "6",
        "default_neighborhood": "Koregaon Park",
        "default_prabhag_id": "18",
        "lat": 18.5350,
        "lon": 73.8850,
        "keywords": ["dhole patil", "koregaon park", "bund garden", "sangamwadi", "ruby hall"]
    },
    {
        "ward_name": "Yerawada - Vadgaonsheri",
        "ward_id": "15",
        "default_neighborhood": "Vadgaonsheri",
        "default_prabhag_id": "3",
        "lat": 18.5529,
        "lon": 73.8930,
        "keywords": ["yerawada", "vadgaonsheri", "kalyani nagar", "shastrinagar"]
    },
    {
        "ward_name": "Nagar Road - Wagholi",
        "ward_id": "17",
        "default_neighborhood": "Viman Nagar",
        "default_prabhag_id": "4",
        "lat": 18.5670,
        "lon": 73.9350,
        "keywords": ["wagholi", "viman nagar", "kharadi", "chandannagar", "ramwadi"]
    },
    {
        "ward_name": "Sinhgad Road",
        "ward_id": "12",
        "default_neighborhood": "Vadgaon Budruk",
        "default_prabhag_id": "33",
        "lat": 18.4750,
        "lon": 73.8250,
        "keywords": ["sinhgad road", "vadgaon budruk", "dhayari", "anand nagar", "nanded city"]
    },
    {
        "ward_name": "Bibwewadi",
        "ward_id": "4",
        "default_neighborhood": "Bibwewadi",
        "default_prabhag_id": "27",
        "lat": 18.4720,
        "lon": 73.8650,
        "keywords": ["bibwewadi", "market yard", "salisbury park", "upper indira nagar"]
    },
    {
        "ward_name": "Dhankawadi - Katraj - Ambegaon",
        "ward_id": "5",
        "default_neighborhood": "Katraj",
        "default_prabhag_id": "37",
        "lat": 18.4650,
        "lon": 73.8500,
        "keywords": ["dhankawadi", "katraj", "ambegaon", "sahakarnagar", "padmavati"]
    },
    {
        "ward_name": "Wanawadi",
        "ward_id": "16",
        "default_neighborhood": "Wanawadi",
        "default_prabhag_id": "24",
        "lat": 18.4950,
        "lon": 73.8900,
        "keywords": ["wanawadi", "fatima nagar", "salunke vihar", "lullanagar"]
    },
    {
        "ward_name": "Kondhwa - Undri",
        "ward_id": "21",
        "default_neighborhood": "Kondhwa",
        "default_prabhag_id": "25",
        "lat": 18.4600,
        "lon": 73.8950,
        "keywords": ["kondhwa", "undri", "nibm", "yewalewadi", "pisoli"]
    }
]


def haversine_distance(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Calculates great-circle distance between two GPS coordinates in kilometers."""
    R = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = (math.sin(dlat / 2) ** 2 +
         math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2)
    return 2 * R * math.asin(math.sqrt(a))


def dms_to_decimal(dms: Tuple, ref: str) -> float:
    """Converts Degrees/Minutes/Seconds tuple from EXIF to decimal degrees."""
    try:
        degrees = float(dms[0])
        minutes = float(dms[1])
        seconds = float(dms[2])
        dd = degrees + (minutes / 60.0) + (seconds / 3600.0)
        if ref.upper() in ["S", "W"]:
            dd = -dd
        return dd
    except Exception:
        return 0.0


def extract_exif_gps(image_input) -> Dict[str, Any]:
    """
    Extracts GPS coordinates (Latitude, Longitude), timestamp, and camera info
    from an image path or raw bytes.
    """
    result = {
        "has_gps": False,
        "latitude": None,
        "longitude": None,
        "timestamp": None,
        "camera_make": None,
        "camera_model": None,
        "error": None
    }

    try:
        if isinstance(image_input, (str, Path)):
            img = Image.open(image_input)
        elif isinstance(image_input, bytes):
            img = Image.open(io.BytesIO(image_input))
        else:
            result["error"] = "Unsupported image format"
            return result

        exif_data = img._getexif()
        if not exif_data:
            result["error"] = "No EXIF metadata present in image (e.g. screenshot or stripped by chat app)"
            return result

        gps_info = {}
        for tag_id, value in exif_data.items():
            tag_name = TAGS.get(tag_id, tag_id)
            if tag_name in ["DateTimeOriginal", "DateTime"]:
                result["timestamp"] = str(value)
            elif tag_name == "Make":
                result["camera_make"] = str(value).strip()
            elif tag_name == "Model":
                result["camera_model"] = str(value).strip()
            elif tag_name == "GPSInfo":
                for sub_id, sub_val in value.items():
                    sub_name = GPSTAGS.get(sub_id, sub_id)
                    gps_info[sub_name] = sub_val

        if "GPSLatitude" in gps_info and "GPSLongitude" in gps_info:
            lat = dms_to_decimal(gps_info["GPSLatitude"], gps_info.get("GPSLatitudeRef", "N"))
            lon = dms_to_decimal(gps_info["GPSLongitude"], gps_info.get("GPSLongitudeRef", "E"))

            # Basic sanity check (Pune region is approx 18.3° to 18.7° N, 73.6° to 74.1° E)
            if 15.0 <= lat <= 25.0 and 70.0 <= lon <= 80.0:
                result["has_gps"] = True
                result["latitude"] = round(lat, 6)
                result["longitude"] = round(lon, 6)
            else:
                result["has_gps"] = True
                result["latitude"] = round(lat, 6)
                result["longitude"] = round(lon, 6)
                result["note"] = "Coordinates outside typical Maharashtra bounds"
        else:
            result["error"] = "EXIF found, but GPS coordinates were not embedded by camera"

    except Exception as e:
        result["error"] = f"EXIF parsing error: {str(e)}"

    return result


def reverse_geocode_pune_coords(lat: float, lon: float) -> Dict[str, Any]:
    """
    Maps GPS (lat, lon) to official Pune Municipal Corporation (PMC) Ward & Prabhag.
    Uses offline centroid distance matching with optional fast reverse geocode.
    """
    # 1. First, check closest PMC Ward Office by Haversine distance
    closest_ward = None
    min_dist = float("inf")

    for w in PMC_WARD_CENTERS:
        dist = haversine_distance(lat, lon, w["lat"], w["lon"])
        if dist < min_dist:
            min_dist = dist
            closest_ward = w

    matched_ward = closest_ward["ward_name"] if closest_ward else "Hadapsar - Manjari"
    matched_nh = closest_ward["default_neighborhood"] if closest_ward else "Manjari Budruk"
    matched_wid = closest_ward["ward_id"] if closest_ward else "8"
    matched_pid = closest_ward["default_prabhag_id"] if closest_ward else "20"
    street_address = f"{matched_nh}, {matched_ward} Ward Office Area, Pune, Maharashtra, India"

    # 2. Try online OpenStreetMap Nominatim reverse geocoding (fast 1.8s timeout)
    try:
        url = f"https://nominatim.openstreetmap.org/reverse?lat={lat}&lon={lon}&format=json&zoom=18&addressdetails=1"
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "SarathiCivicApp/1.0 (Pune Municipal Corporation Companion)"}
        )
        with urllib.request.urlopen(req, timeout=1.8) as resp:
            data = json.loads(resp.read().decode())
            addr = data.get("address", {})
            building = addr.get("amenity") or addr.get("building") or addr.get("shop") or ""
            house_no = addr.get("house_number") or ""
            road = addr.get("road") or addr.get("pedestrian") or ""
            suburb = addr.get("suburb") or addr.get("neighbourhood") or addr.get("residential") or ""
            postcode = addr.get("postcode") or ""

            if suburb:
                matched_nh = suburb
                suburb_lower = suburb.lower()
                for w in PMC_WARD_CENTERS:
                    if any(k in suburb_lower for k in w["keywords"]):
                        matched_ward = w["ward_name"]
                        matched_wid = w["ward_id"]
                        matched_pid = w["default_prabhag_id"]
                        break

            parts = []
            for p in [house_no, building, road, matched_nh, f"{matched_ward} Ward", "Pune", f"Maharashtra {postcode}".strip()]:
                if p and p.lower() not in " ".join(parts).lower():
                    parts.append(p)
            if parts:
                street_address = ", ".join(parts)
    except Exception:
        # Gracefully rely on offline PMC centroid calculation
        pass

    return {
        "matched_neighborhood": matched_nh,
        "street_address": street_address,
        "administrative_ward": matched_ward,
        "ward_id": matched_wid,
        "prabhag_id": matched_pid,
        "distance_to_ward_km": round(min_dist, 2),
        "confidence": 0.98 if min_dist < 6.0 else 0.85,
        "source": "EXIF GPS Geolocation"
    }
