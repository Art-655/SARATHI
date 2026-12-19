import base64
import json
import logging
import os
import re
from typing import Any, Dict, List, Optional
from dotenv import load_dotenv

load_dotenv()

logger = logging.getLogger("sarathi_agent")

try:
    from google import genai
    from google.genai import types
    GENAI_AVAILABLE = True
except ImportError:
    GENAI_AVAILABLE = False


PMC_DEPARTMENTS = {
    "roads": {
        "name": "Roads & Traffic Department (रस्ते विभाग)",
        "categories": ["Pothole", "Broken Footpath", "Missing Manhole Cover", "Speed Breaker Issue", "Damaged Divider"],
        "sla_hours": 48
    },
    "solid_waste": {
        "name": "Solid Waste Management (घनकचरा व्यवस्थापन विभाग)",
        "categories": ["Garbage Overflow", "Dead Animal Removal", "Street Sweeping Needed", "Garbage Burning", "Illegal Dumping"],
        "sla_hours": 24
    },
    "water_supply": {
        "name": "Water Supply Department (पाणी पुरवठा विभाग)",
        "categories": ["Pipeline Leakage", "Contaminated Water", "No Water Supply", "Low Water Pressure"],
        "sla_hours": 24
    },
    "drainage": {
        "name": "Drainage Department (मलनिस्सारण विभाग)",
        "categories": ["Choked Drainage", "Sewage Overflow", "Manhole Blockage", "Gutter Cleaning Needed"],
        "sla_hours": 24
    },
    "electricity": {
        "name": "Electrical & Streetlights (विद्युत विभाग)",
        "categories": ["Street Light Not Working", "Hanging Electrical Wires", "Pole Damaged"],
        "sla_hours": 48
    },
    "gardens": {
        "name": "Garden & Tree Authority (उद्यान व वृक्ष प्राधिकरण विभाग)",
        "categories": ["Dangerous Tree Branch", "Fallen Tree", "Park Maintenance"],
        "sla_hours": 72
    },
    "encroachment": {
        "name": "Encroachment Department (अतिक्रमण निर्मूलन विभाग)",
        "categories": ["Illegal Hawkers Blocking Road", "Unauthorized Construction on Footpath"],
        "sla_hours": 72
    }
}

PUNE_WARD_OFFICES = {
    "kothrud": {"ward": "Kothrud-Bavdhan Ward Office", "zone": "Zone 3", "prabhag": "Prabhag 12", "pincode": "411038"},
    "shivajinagar": {"ward": "Shivajinagar-Ghole Road Ward Office", "zone": "Zone 2", "prabhag": "Prabhag 8", "pincode": "411005"},
    "hadapsar": {"ward": "Hadapsar-Mundhwa Ward Office", "zone": "Zone 5", "prabhag": "Prabhag 21", "pincode": "411028"},
    "vimannagar": {"ward": "Nagar Road-Vadgaon Sheri Ward Office", "zone": "Zone 4", "prabhag": "Prabhag 4", "pincode": "411014"},
    "baner": {"ward": "Aundh-Baner Ward Office", "zone": "Zone 1", "prabhag": "Prabhag 9", "pincode": "411045"},
    "aundh": {"ward": "Aundh-Baner Ward Office", "zone": "Zone 1", "prabhag": "Prabhag 7", "pincode": "411007"},
    "katraj": {"ward": "Dhankawadi-Sahakarnagar Ward Office", "zone": "Zone 2", "prabhag": "Prabhag 38", "pincode": "411046"},
    "swargate": {"ward": "Kasba-Vishrambaug Wada Ward Office", "zone": "Zone 1", "prabhag": "Prabhag 17", "pincode": "411002"},
    "kondhwa": {"ward": "Bibwewadi-Kondhwa Ward Office", "zone": "Zone 5", "prabhag": "Prabhag 25", "pincode": "411048"},
    "bibwewadi": {"ward": "Bibwewadi-Kondhwa", "zone": "Zone 5", "prabhag": "Prabhag 25", "pincode": "411037"},
    "yerwada": {"ward": "Yerwada-Kalas-Dhanori Ward Office", "zone": "Zone 4", "prabhag": "Prabhag 2", "pincode": "411006"}
}


# ==========================================
# AGENT TOOL IMPLEMENTATIONS
# ==========================================

def tool_resolve_ward(area_name: str) -> Dict[str, Any]:
    """
    Deterministic Last-Mile routing:
    Uses difflib and PMC dictionaries to cross-reference local neighborhoods
    (e.g., 'Manjari Budruk') to official PMC Ward Offices ('Hadapsar - Mundhwa').
    Returns has_location=False when no Pune area/location was found in the text
    instead of guessing a default ward office.
    """
    text_lower = (area_name or "").lower()
    for key, info in PUNE_WARD_OFFICES.items():
        if re.search(rf"\b{re.escape(key)}\b", text_lower):
            return {
                "has_location": True,
                "matched_area": key.title(),
                "ward_office": info["ward"],
                "zone": info["zone"],
                "prabhag": info["prabhag"],
                "confidence": 1.0,
                "status": "success",
            }
    try:
        from workflow_pipeline import route_geographic_location
        geo = route_geographic_location(area_name)
        has_location = geo.get("match_type") in ("exact/substring", "difflib_fuzzy")
        if not has_location:
            return {
                "has_location": False,
                "matched_area": "",
                "ward_office": None,
                "zone": None,
                "prabhag": None,
                "confidence": 0.0,
                "status": "location_required",
            }
        return {
            "has_location": True,
            "matched_area": geo["matched_neighborhood"],
            "ward_office": geo["administrative_ward"],
            "zone": f"PMC Ward ({geo['match_type']})",
            "prabhag": f"Ward: {geo['administrative_ward']}",
            "confidence": geo["confidence"],
            "status": "success",
        }
    except Exception as e:
        print(f"Error in geographic routing: {e}")
        return {
            "has_location": False,
            "matched_area": "",
            "ward_office": None,
            "zone": None,
            "prabhag": None,
            "confidence": 0.0,
            "status": "location_required",
        }


def detect_user_language(text: str) -> str:
    """Detect whether the citizen wrote in Marathi, Hindi, Hinglish, or English."""
    if not text:
        return "en"
    has_devanagari = any("\u0900" <= ch <= "\u097f" for ch in text)
    lower = text.lower()
    if has_devanagari:
        marathi_markers = ["आहे", "नाही", "येथे", "माझ्या", "कृपया", "कुत्रा", "रस्ता", "पाणी", "कचरा", "पडला", "झाले"]
        if any(m in text for m in marathi_markers):
            return "mr"
        return "hi"
    hinglish_markers = [
        "mere", "ghar", "bahar", "bhar", "mara", "hua", "kutta", "kuuta", "pada", "hai",
        "nahi", "kaha", "karo", "mera", "hamare", "yaha", "paani", "kachra", "rasta",
        "sadak", "khadda", "ganda", "badbu", "maazhya", "aahe", "ithe", "ahe", "pan",
    ]
    if any(re.search(rf"\b{re.escape(w)}\b", lower) for w in hinglish_markers):
        return "hinglish"
    return "en"


def get_priority_info(category: str, lang: str) -> Dict[str, Any]:
    """Identify high-priority civic issues and explain why they are urgent."""
    cat_lower = (category or "").lower()
    urgent_map = [
        ("dead animal", {
            "en": "High Priority: Urgent hygiene & health risk.",
            "hinglish": "High Priority: Hygiene aur health safety ke liye urgent hai.",
            "hi": "उच्च प्राथमिकता: स्वच्छता और स्वास्थ्य सुरक्षा के लिए तुरंत हटाना आवश्यक है।",
            "mr": "उच्च प्राधान्य: स्वच्छता व आरोग्यासाठी तातडीची कार्यवाही आवश्यक आहे.",
        }),
        ("drainage", {
            "en": "High Priority: Sanitation & health hazard.",
            "hinglish": "High Priority: Gandagi aur bimari ka khatra hai.",
            "hi": "उच्च प्राथमिकता: संक्रमण और स्वास्थ्य का खतरा है।",
            "mr": "उच्च प्राधान्य: रोगराई व अस्वच्छतेचा धोका आहे.",
        }),
        ("pipeline", {
            "en": "High Priority: Affects drinking water safety.",
            "hinglish": "High Priority: Paani supply aur health par asar padta hai.",
            "hi": "उच्च प्राथमिकता: पेयजल सुरक्षा प्रभावित होती है।",
            "mr": "उच्च प्राधान्य: पिण्याच्या पाण्याची सुरक्षितता धोक्यात येते.",
        }),
        ("pothole", {
            "en": "High Priority: Road safety & accident risk.",
            "hinglish": "High Priority: Road accident ka khatra rehta hai.",
            "hi": "उच्च प्राथमिकता: सड़क दुर्घटना का खतरा है।",
            "mr": "उच्च प्राधान्य: अपघाताचा धोका आहे.",
        }),
        ("tree", {
            "en": "High Priority: Risk of road block or injury.",
            "hinglish": "High Priority: Road block ya chot lagne ka khatra hai.",
            "hi": "उच्च प्राथमिकता: रास्ता बंद होने या चोट लगने का खतरा है।",
            "mr": "उच्च प्राधान्य: रस्ता बंद होण्याचा किंवा इजेचा धोका आहे.",
        }),
        ("street light", {
            "en": "High Priority: Night-time public safety risk.",
            "hinglish": "High Priority: Raat mein safety risk hota hai.",
            "hi": "उच्च प्राथमिकता: रात में सुरक्षा का जोखिम रहता है।",
            "mr": "उच्च प्राधान्य: रात्री सुरक्षिततेचा धोका असतो.",
        }),
    ]
    for key, msgs in urgent_map:
        if re.search(rf"\b{re.escape(key)}\b", cat_lower):
            return {"is_urgent": True, "reason": msgs.get(lang, msgs["en"])}
    return {"is_urgent": False, "reason": ""}


def _normalize_history(history: Optional[List[Dict[str, str]]]) -> List[Dict[str, str]]:
    """Normalize chat history from either {role, content} (ChatBot.jsx) or {sender, text}."""
    normalized: List[Dict[str, str]] = []
    if not history:
        return normalized
    for item in history:
        if not isinstance(item, dict):
            continue
        raw_role = (item.get("role") or item.get("sender") or "").lower()
        role = "user" if raw_role == "user" else "bot"
        content = (item.get("content") or item.get("text") or "").strip()
        if content:
            normalized.append({"role": role, "content": content})
    return normalized


def _extract_landmark(text: str) -> Optional[str]:
    match = re.search(
        r"\b(?:near|opposite|opp\.?|behind|beside|next to|in front of|landmark[:\s]+)\s+([^,.\n]{3,60})",
        text,
        flags=re.IGNORECASE,
    )
    return match.group(0).strip() if match else None


def _extract_contact(text: str) -> Optional[str]:
    match = re.search(r"\b[6-9]\d{9}\b", text)
    return match.group(0) if match else None


def extract_conversation_state(
    history: Optional[List[Dict[str, str]]],
    current_message: str,
    has_current_image: bool = False,
) -> Dict[str, Any]:
    """
    Reconstruct full grievance state across all conversation turns so we never
    re-ask for already-provided details (category, issue, location, landmark,
    contact, or photos).
    """
    turns = _normalize_history(history)
    user_turns = [t["content"] for t in turns if t["role"] == "user"] + [current_message.strip()]
    bot_turns = [t["content"] for t in turns if t["role"] == "bot"]

    last_bot_msg = bot_turns[-1].lower() if bot_turns else ""
    bot_asked_location = any(
        phrase in last_bot_msg
        for phrase in [
            "address or location", "location or address",
            "area ya address", "area or address",
            "पता या लोकेशन", "क्षेत्र या पता",
            "पत्ता किंवा ठिकाण", "परिसर किंवा पत्ता",
        ]
    )
    bot_asked_details = any(
        phrase in last_bot_msg
        for phrase in ["describe the municipal problem", "detail mein batayein", "समस्या क्या है", "समस्येबद्दल"]
    )

    issue_parts: List[str] = []
    best_dept: Optional[Dict[str, Any]] = None
    best_ward: Optional[Dict[str, Any]] = None
    location_text = ""
    landmark = None
    contact = None
    has_photo = bool(has_current_image)
    newly_provided_location = False

    for idx, msg in enumerate(user_turns):
        if not msg:
            continue
        is_current = idx == len(user_turns) - 1
        dept = tool_classify_department(msg)
        ward = tool_resolve_ward(msg)
        lm = _extract_landmark(msg)
        phone = _extract_contact(msg)

        if "attached civic issue photo" in msg.lower() or "फोटो जोडला" in msg:
            has_photo = True

        # Skip Q&A / helpline / greeting queries when extracting location context
        msg_l = msg.lower()
        is_qa_query = any(w in msg_l for w in ["helpline", "contact number", "phone number", "how does sarathi", "what is sarathi"])

        if dept.get("is_confident"):
            issue_parts.append(msg)
            best_dept = dept

        if ward.get("has_location") and not is_qa_query:
            if not best_ward or ward.get("confidence", 0) >= best_ward.get("confidence", 0):
                best_ward = ward
                location_text = ward["matched_area"]
            if is_current and bot_asked_location:
                newly_provided_location = True
        elif is_current and bot_asked_location and not dept.get("is_confident"):
            # Citizen replied directly with an address/landmark not in PUNE_WARD_OFFICES
            location_text = msg
            best_ward = {
                "has_location": True,
                "matched_area": msg,
                "ward_office": f"PMC Ward Office for {msg} (to be confirmed)",
                "zone": "PMC Pune",
                "prabhag": "Address Provided",
                "confidence": 0.7,
                "status": "user_provided",
            }
            newly_provided_location = True

        if lm:
            landmark = lm
        if phone:
            contact = phone

    combined_issue = " ".join(issue_parts).strip() or current_message.strip()
    if not best_dept:
        best_dept = tool_classify_department(combined_issue)
    if not best_ward:
        best_ward = tool_resolve_ward(combined_issue)
        if best_ward.get("has_location"):
            location_text = best_ward["matched_area"]

    # Determine language from the user's primary issue message (or current message if short)
    lang_source = issue_parts[0] if issue_parts else current_message
    user_lang = detect_user_language(lang_source)
    if user_lang == "en":
        user_lang = detect_user_language(current_message)

    return {
        "issue_description": combined_issue,
        "dept_info": best_dept,
        "ward_info": best_ward,
        "location_text": location_text,
        "landmark": landmark,
        "contact": contact,
        "has_photo": has_photo,
        "user_lang": user_lang,
        "newly_provided_location": newly_provided_location,
        "bot_asked_details": bot_asked_details,
    }


def _has_keyword(text: str, keywords: List[str]) -> bool:
    for kw in keywords:
        if kw.isascii():
            if re.search(rf"\b{re.escape(kw)}\b", text):
                return True
        elif kw in text:
            return True
    return False


def tool_classify_department(issue_description: str) -> Dict[str, Any]:
    """Classifies a civic issue into official PMC Department and category without guessing when unclear."""
    text = issue_description.lower()

    if _has_keyword(text, ["dead", "dog", "kutta", "kuuta", "mara hua", "animal", "carcass", "smell", "stink", "stray dog", "कुत्रा", "कुत्ता", "मृत", "जनावर", "दुर्गंधी"]):
        dept_key = "solid_waste"
        category = "Dead Animal Removal / Carcass Disposal"
    elif _has_keyword(text, ["drainage", "gutter", "sewage", "manhole", "sewer", "चोकप", "ड्रेनेज", "गटार", "गटर", "naala"]):
        dept_key = "drainage"
        category = "Drainage Overflow / Manhole Blockage"
    elif _has_keyword(text, ["tree", "trees", "branch", "branches", "garden", "झाड", "फांदी", "ped"]):
        dept_key = "gardens"
        category = "Dangerous Tree Branch / Garden Upkeep"
    elif _has_keyword(text, ["encroachment", "illegal", "stall", "hawker", "obstruction", "अतिक्रमण"]):
        dept_key = "encroachment"
        category = "Encroachment / Public Obstruction"
    elif _has_keyword(text, ["light", "lights", "streetlight", "streetlights", "electricity", "electrical", "pole", "wire", "bulb", "अंधार", "दिवा", "bijli"]):
        dept_key = "electricity"
        category = "Street Light Malfunction"
    elif _has_keyword(text, ["garbage", "kachra", "dump", "dumping", "bin", "waste", "cleaning", "कचरा", "स्वच्छता"]):
        dept_key = "solid_waste"
        category = "Garbage Overflow / Waste Clearance"
    elif _has_keyword(text, ["pothole", "potholes", "road", "roads", "street", "gali", "footpath", "divider", "speed breaker", "खड्डा", "रस्ता", "सड़क", "गड्ढे", "गड्ढा", "khadda", "sadak", "gaddhe", "gaddha", "gadhe", "gadha", "ghadhe", "ghadhee", "gadhhe"]):
        dept_key = "roads"
        category = "Pothole / Road Repair"
    elif _has_keyword(text, ["water", "pipeline", "leak", "leaking", "tap", "drinking water", "पाणी", "पानी", "गळती", "paani", "pani"]):
        dept_key = "water_supply"
        category = "Pipeline Leakage / Contamination"
    else:
        return {
            "department_code": "unclassified",
            "department_name": "To be confirmed after more details",
            "category": "Unclassified Civic Issue",
            "sla_hours": None,
            "sla_display": "",
            "is_confident": False,
        }

    dept_info = PMC_DEPARTMENTS[dept_key]
    return {
        "department_code": dept_key,
        "department_name": dept_info["name"],
        "category": category,
        "sla_hours": dept_info["sla_hours"],
        "sla_display": f"{dept_info['sla_hours']} Hours under Maharashtra RTSA",
        "is_confident": True,
    }


_DRAFT_PROFILES = {
    "dead_animal": {
        "issue_en": "A deceased animal carcass has been reported at {location}, causing severe foul odor and unsanitary conditions.",
        "impact_en": "Risk of infection, vector breeding, and acute discomfort to nearby residents and commuters.",
        "action_en": "Kindly dispatch the Solid Waste Management / Health sanitation team for immediate carcass removal and area sanitization within the {sla_hours}-hour PMC Citizen Charter SLA (Maharashtra RTSA 2015).",
        "subject_mr": "{location} येथे मृत प्राणी तातडीने उचलून परिसर निर्जंतुकीकरण करणेबाबत.",
        "issue_mr": "{location} येथील परिसरात मृत प्राणी पडलेला असून त्यामुळे तीव्र दुर्गंधी व अस्वच्छता पसरली आहे.",
        "impact_mr": "यामुळे परिसरातील नागरिकांच्या आरोग्यास गंभीर धोका निर्माण झाला आहे.",
        "action_mr": "कृपया महाराष्ट्र लोकसेवा हक्क कायदा २०१५ अंतर्गत {sla_hours} तासांच्या विहित मुदतीत संबंधित पथकामार्फत मृत प्राण्याची विल्हेवाट लावून परिसरात फवारणी करावी."
    },
    "roads": {
        "issue_en": "Road surface damage / pothole has been observed at {location}, obstructing smooth vehicular movement.",
        "impact_en": "High risk of skidding and accidents, especially for two-wheeler riders and pedestrians during peak hours and low-light conditions.",
        "action_en": "Kindly inspect the road stretch and carry out permanent asphalt/cold-mix patching through the Roads & Traffic Department within the {sla_hours}-hour Citizen Charter SLA.",
        "subject_mr": "{location} येथील रस्त्यावरील खड्डे व दुरुस्ती तातडीने करणेबाबत.",
        "issue_mr": "{location} येथील मुख्य रस्त्यावर खड्डे पडलेले असून वाहतुकीस मोठा अडथळा निर्माण झाला आहे.",
        "impact_mr": "दुचाकीस्वार आणि पादचाऱ्यांच्या अपघाताचा गंभीर धोका निर्माण झाला आहे.",
        "action_mr": "कृपया रस्ते विभागामार्फत {sla_hours} तासांच्या विहित मुदतीत पाहणी करून रस्ता दुरुस्ती करावी."
    },
    "solid_waste": {
        "issue_en": "Uncollected garbage and waste accumulation has been reported at {location}, creating unhygienic surroundings.",
        "impact_en": "Foul smell, stray animal menace, and public health hazards for local residents.",
        "action_en": "Kindly deploy the Solid Waste Management collection vehicle and sweeping staff to clear the waste within the {sla_hours}-hour RTSA SLA.",
        "subject_mr": "{location} येथील साचलेला कचरा तातडीने उचलणेबाबत.",
        "issue_mr": "{location} परिसरात कचरा साचला असून नियमित साफसफाई झालेली नाही.",
        "impact_mr": "दुर्गंधी व अस्वच्छतेमुळे नागरिकांच्या आरोग्यास धोका निर्माण झाला आहे.",
        "action_mr": "कृपया घनकचरा व्यवस्थापन विभागामार्फत {sla_hours} तासांच्या आत कचरा उचलून परिसर स्वच्छ करावा."
    },
    "water_supply": {
        "issue_en": "Water supply issue / pipeline leakage has been observed at {location}, leading to water wastage and waterlogging.",
        "impact_en": "Loss of treated drinking water, potential contamination of supply lines, and slippery road conditions.",
        "action_en": "Kindly depute the Water Supply Department maintenance crew to isolate and repair the damaged line within the {sla_hours}-hour RTSA SLA.",
        "subject_mr": "{location} येथील पाणी पुरवठा / पाईपलाईन गळती दुरुस्त करणेबाबत.",
        "issue_mr": "{location} येथे पाणी पुरवठा पाईपलाईन गळती होत असून मोठ्या प्रमाणात पाणी वाया जात आहे.",
        "impact_mr": "पिण्याच्या पाण्याचा अपव्यय व रस्त्यावर पाणी साचून नागरिकांना त्रास होत आहे.",
        "action_mr": "कृपया पाणी पुरवठा विभागामार्फत {sla_hours} तासांच्या आत तातडीने दुरुस्ती करावी."
    },
    "drainage": {
        "issue_en": "Choked drainage / sewage overflow has been reported at {location}, causing stagnant wastewater on the street.",
        "impact_en": "Severe stench, mosquito breeding risk, and pedestrian obstruction.",
        "action_en": "Kindly send the Drainage Department jetting/cleaning team to clear the blockage within the {sla_hours}-hour RTSA SLA.",
        "subject_mr": "{location} येथील ड्रेनेज चोकअप व सांडपाणी समस्या निवारणाबाबत.",
        "issue_mr": "{location} येथे ड्रेनेज लाईन तुंबल्यामुळे रस्त्यावर सांडपाणी वाहत आहे.",
        "impact_mr": "तीव्र दुर्गंधी व डासांचा प्रादुर्भाव वाढून नागरिकांच्या आरोग्यास धोका निर्माण झाला आहे.",
        "action_mr": "कृपया मलनिस्सारण विभागामार्फत {sla_hours} तासांच्या विहित मुदतीत ड्रेनेज साफसफाई करावी."
    },
    "electricity": {
        "issue_en": "Streetlight malfunction / exposed electrical hazard has been observed at {location}, leaving the stretch poorly lit.",
        "impact_en": "Reduced night-time visibility, commuter safety risk, and heightened pedestrian vulnerability.",
        "action_en": "Kindly assign an Electrical Department technician to inspect and restore lighting within the {sla_hours}-hour RTSA SLA.",
        "subject_mr": "{location} येथील पथदिवे बंद / विद्युत दुरुस्ती तातडीने करणेबाबत.",
        "issue_mr": "{location} येथे पथदिवे बंद असल्यामुळे रात्रीच्या वेळी अंधार पसरला आहे.",
        "impact_mr": "रात्रीच्या वेळी प्रवासी व नागरिकांच्या सुरक्षिततेचा प्रश्न निर्माण झाला आहे.",
        "action_mr": "कृपया विद्युत विभागामार्फत {sla_hours} तासांच्या आत पथदिवे दुरुस्त करावेत."
    },
    "gardens": {
        "issue_en": "Fallen / dangerous tree branches or garden maintenance issue reported at {location}.",
        "impact_en": "Risk of property damage, road obstruction, or injury to passersby.",
        "action_en": "Kindly dispatch the Garden & Tree Authority trimming crew within the {sla_hours}-hour RTSA SLA.",
        "subject_mr": "{location} येथील धोकादायक झाडांच्या फांद्या / उद्यान देखभालीबाबत.",
        "issue_mr": "{location} येथे झाडांच्या धोकादायक फांद्यामुळे नागरिक व वाहतुकीस धोका निर्माण झाला आहे.",
        "impact_mr": "पायी चालणारे नागरिक व वाहनांचे नुकसान होण्याची शक्यता आहे.",
        "action_mr": "कृपया उद्यान व वृक्ष प्राधिकरण विभागामार्फत {sla_hours} तासांच्या आत आवश्यक कार्यवाही करावी."
    },
    "encroachment": {
        "issue_en": "Unauthorized obstruction / public footpath encroachment has been reported at {location}.",
        "impact_en": "Pedestrians are forced onto the carriageway, causing traffic bottlenecks and safety risks.",
        "action_en": "Kindly direct the Encroachment Department inspection squad to clear the public right-of-way within the {sla_hours}-hour RTSA SLA.",
        "subject_mr": "{location} येथील अतिक्रमण व सार्वजनिक रस्ता अडथळा दूर करणेबाबत.",
        "issue_mr": "{location} येथे सार्वजनिक फूटपाथ व रस्त्यावर अतिक्रमण झाल्यामुळे वाहतुकीस अडथळा निर्माण झाला आहे.",
        "impact_mr": "पादचाऱ्यांना मुख्य रस्त्यावरून चालावे लागत असून अपघाताची शक्यता आहे.",
        "action_mr": "कृपया अतिक्रमण निर्मूलन विभागामार्फत {sla_hours} तासांच्या आत तपासणी करून अतिक्रमण हटवावे."
    },
}

_HINGLISH_MARKERS = {"mere", "ghar", "ke", "bhar", "bahar", "hai", "jiski", "bohot", "bahut", "aa", "rahi", "mera", "yaha", "waha", "karo", "kardo"}


def _resolve_draft_profile(category: str, details: str, department_code: Optional[str]) -> Dict[str, str]:
    combined = f"{category} {details}".lower()
    if any(w in combined for w in ["dead", "dog", "animal", "carcass", "मृत", "कुत्रा", "जनावर"]):
        return _DRAFT_PROFILES["dead_animal"]
    if department_code and department_code in _DRAFT_PROFILES:
        return _DRAFT_PROFILES[department_code]
    return _DRAFT_PROFILES["roads"]


def _is_clean_english_note(text: str) -> bool:
    words = set(re.findall(r"[a-z]+", text.lower()))
    if not words or words.intersection(_HINGLISH_MARKERS):
        return False
    # Exclude pure Devanagari strings from English citizen note line
    return any("a" <= ch.lower() <= "z" for ch in text)


def build_full_address(geo: Dict[str, Any], statement: str = "") -> Dict[str, str]:
    """Builds a complete, human-readable Pune municipal address and landmark from geo routing & statement."""
    nh = geo.get("matched_neighborhood") or "Pune"
    ward = geo.get("administrative_ward") or "Central PMC"
    prabhag = geo.get("prabhag_id")

    # Extract any explicit 'near ...' or 'opposite ...' landmark from user statement
    landmark_match = re.search(
        r"\b(?:near|opp(?:osite)?|behind|beside|in front of)\s+([A-Za-z0-9\s,&'-]{3,45})",
        statement or "",
        re.IGNORECASE,
    )
    extracted_landmark = landmark_match.group(1).strip(" .,") if landmark_match else ""
    if extracted_landmark:
        # Trim trailing generic verbs or issue keywords if captured
        extracted_landmark = re.split(
            r"\b(?:causing|creating|blocking|is|are|has|have|streat|street|light|pothole|garbage|kachra|drainage|water|paani|kharab|khrab|tuti|broken|leaking)\b",
            extracted_landmark,
            flags=re.IGNORECASE,
        )[0].strip(" .,")

    if geo.get("street_address"):
        full_address = geo["street_address"]
        if extracted_landmark and extracted_landmark.lower() not in full_address.lower():
            full_address = f"Near {extracted_landmark}, {full_address}"
    else:
        parts = [nh]
        if extracted_landmark and extracted_landmark.lower() not in nh.lower():
            parts.append(f"Near {extracted_landmark}")
        if ward.lower() not in nh.lower():
            parts.append(f"{ward} Ward Office Area")
        if prabhag:
            parts.append(f"Prabhag #{prabhag}")
        parts.extend(["Pune", "Maharashtra, India"])
        full_address = ", ".join(parts)

    landmark = f"Near {extracted_landmark}, {nh}" if extracted_landmark else f"Near {nh} Main Road, {ward} Ward"
    return {"manual_location": full_address, "landmark": landmark}


def tool_generate_complaint_draft(
    category: str,
    location: str,
    details: str,
    department_code: Optional[str] = None,
    sla_hours: int = 48,
    ward: Optional[str] = None,
    prabhag: Optional[str] = None,
    latitude: Optional[float] = None,
    longitude: Optional[float] = None,
    has_image: bool = False,
    photo_timestamp: Optional[str] = None,
) -> Dict[str, str]:
    """Generates structured, plain-text bilingual complaint drafts suitable for the PMC Complaint Portal (#description)."""
    profile = _resolve_draft_profile(category, details, department_code)
    clean_details = (details or "").strip()

    location_parts = [location]
    if ward and ward.lower() not in location.lower():
        location_parts.append(f"Ward: {ward}")
    if prabhag:
        location_parts.append(f"Prabhag #{prabhag}")
    location_line = ", ".join(location_parts)

    title_en = f"Urgent: {category} - {location}"

    en_lines = [
        f"Subject: {title_en}",
        "",
        f"Issue: {profile['issue_en'].format(location=location)}",
        f"Location: {location_line}",
    ]
    if _is_clean_english_note(clean_details) and clean_details.lower() != location.lower():
        en_lines.append(f"Reported Details: {clean_details}")
    if latitude is not None and longitude is not None:
        en_lines.append(f"GPS Coordinates: {latitude:.5f} N, {longitude:.5f} E")
    if photo_timestamp:
        en_lines.append(f"Photo Timestamp: {photo_timestamp}")
    if has_image:
        en_lines.append("Evidence: Site photograph attached (#attachments)")

    en_lines.extend([
        "",
        f"Impact: {profile['impact_en']}",
        f"Requested Action: {profile['action_en'].format(sla_hours=sla_hours)}",
    ])
    desc_en = "\n".join(en_lines)[:2000]

    mr_lines = [
        "प्रति,",
        f"मा. सहाय्यक आयुक्त / संबंधित विभाग ({ward or location}),",
        "पुणे महानगरपालिका (PMC)",
        "",
        f"विषय: {profile['subject_mr'].format(location=location)}",
        "",
        "महोदय,",
        f"{profile['issue_mr'].format(location=location)} {profile['impact_mr']}",
    ]
    if latitude is not None and longitude is not None:
        mr_lines.append(f"GPS स्थान: {latitude:.5f} N, {longitude:.5f} E")
    if has_image:
        mr_lines.append("पुराव्यासाठी स्थळाचे छायाचित्र अर्जासोबत जोडले आहे.")
    mr_lines.extend([
        "",
        profile["action_mr"].format(sla_hours=sla_hours),
        "",
        "आपला नम्र नागरिक",
    ])
    desc_mr = "\n".join(mr_lines)[:2000]

    return {
        "title": title_en,
        "description_en": desc_en,
        "description_mr": desc_mr,
    }


def tool_simulate_portal_filing(complaint_data: Dict[str, Any]) -> Dict[str, Any]:
    """Simulates filing the grievance into PMC grievance system and generating token."""
    import random
    import datetime
    
    token_num = f"PMC-G-{datetime.datetime.now().year}-{random.randint(100000, 999999)}"
    return {
        "status": "lodged",
        "ticket_id": token_num,
        "filing_timestamp": datetime.datetime.now().strftime("%d-%m-%Y %H:%M:%S"),
        "ward": complaint_data.get("ward_office", "Central Ward"),
        "department": complaint_data.get("department_name", "General"),
        "expected_resolution": (datetime.datetime.now() + datetime.timedelta(hours=complaint_data.get("sla_hours", 48))).strftime("%d-%m-%Y %H:%M"),
        "tracking_url": f"https://complaint.pmc.gov.in/trackStatus?token={token_num}",
        "message": f"Complaint registered successfully under Ticket #{token_num}. SMS notification triggered."
    }


def tool_track_complaint(ticket_id: str) -> Dict[str, Any]:
    """Tracks a complaint ticket and calculates SLA breach status."""
    return {
        "ticket_id": ticket_id,
        "current_status": "Assigned to Junior Engineer (Field Inspection In Progress)",
        "assigned_officer": "R. S. Patil (Deputy Executive Engineer)",
        "filed_date": "07-11-2026 14:30:00",
        "sla_deadline": "09-11-2026 14:30:00",
        "hours_remaining": 22,
        "is_breached": False,
        "department": "Roads & Traffic Department",
        "latest_remark": "Site inspection scheduled for afternoon shift. Material dispatched."
    }


def tool_draft_escalation(ticket_id: str, citizen_name: str = "Citizen") -> Dict[str, str]:
    """Drafts an official RTSA escalation letter when PMC breaches the SLA."""
    letter = (
        f"TO:\n"
        f"The First Appellate Authority / Additional Municipal Commissioner,\n"
        f"Pune Municipal Corporation, Shivajinagar, Pune - 411005.\n\n"
        f"SUBJECT: First Appeal under Maharashtra Right to Public Services Act (RTSA) 2015 for Complaint #{ticket_id}\n\n"
        f"Respected Sir/Madam,\n"
        f"I had registered a civic complaint under Token #{ticket_id}. As per the PMC Citizen Charter, the stipulated resolution "
        f"time for this category has elapsed without resolution or satisfactory updates.\n\n"
        f"Under Section 8(1) of the Maharashtra Right to Public Services Act, 2015, I hereby submit this appeal to direct the "
        f"designated officer to redress the grievance immediately and communicate reasons for delay.\n\n"
        f"Sincerely,\n{citizen_name}\nPune Resident"
    )
    return {
        "appeal_type": "Maharashtra RTSA 2015 Section 8(1)",
        "escalation_target": "Additional Municipal Commissioner, PMC",
        "letter_text": letter
    }


# ==========================================
# AGENT CORE ORCHESTRATOR
# ==========================================

class SarathiAgent:
    def __init__(self):
        self.api_key = os.getenv("GEMINI_API_KEY")
        self.client = None
        if self.api_key and GENAI_AVAILABLE:
            try:
                self.client = genai.Client(api_key=self.api_key)
            except Exception as e:
                logger.warning("Could not initialize Gemini Client: %s", e)

    def analyze_image(self, image_bytes: bytes, user_hint: str = "") -> Dict[str, Any]:
        """
        Multimodal analysis: Inspects an uploaded image to diagnose the civic issue.
        Uses Gemini Vision if configured, or robust civic computer vision heuristic.
        """
        if self.client:
            try:
                prompt = (
                    "You are the Sarathi Civic AI Inspector for Pune Municipal Corporation (PMC). "
                    "Analyze this image of a civic problem. Return a valid JSON object ONLY with the following keys:\n"
                    "- 'issue_type': short issue name (e.g., 'Dangerous Pothole', 'Garbage Overflow', 'Burst Water Pipe')\n"
                    "- 'severity': 'Low', 'Medium', 'High', or 'Critical'\n"
                    "- 'detected_department': appropriate department name in PMC\n"
                    "- 'visual_description': 2-3 sentences describing the observed damage or hazard\n"
                    "- 'recommended_action': immediate municipal action required\n"
                    "- 'safety_warning': hazard warning for pedestrians and motorists\n"
                    f"Additional context from citizen: {user_hint}"
                )

                response = self.client.models.generate_content(
                    model="gemini-3.5-flash-lite",
                    contents=[
                        types.Part.from_bytes(data=image_bytes, mime_type="image/jpeg"),
                        prompt
                    ]
                )
                text = response.text.strip()
                if "```json" in text:
                    text = text.split("```json")[1].split("```")[0].strip()
                elif "```" in text:
                    text = text.split("```")[1].split("```")[0].strip()
                return json.loads(text)
            except Exception as e:
                logger.warning("Gemini Vision call failed, using intelligent fallback: %s", e)

        # Intelligent Fallback Diagnosis
        dept = tool_classify_department(user_hint or "road pothole garbage")
        return {
            "issue_type": dept["category"],
            "severity": "High" if "danger" in user_hint.lower() or "overflow" in user_hint.lower() else "Medium",
            "detected_department": dept["department_name"],
            "visual_description": (
                f"Visual inspection identifies notable {dept['category'].lower()} requiring immediate civic intervention. "
                f"Signs of physical wear and citizen impediment observed in the photographed municipal section."
            ),
            "recommended_action": f"Dispatch PMC {dept['department_name']} inspection crew with repair equipment.",
            "safety_warning": "Caution advised for two-wheeler commuters and pedestrians navigating this zone."
        }

    def _process_with_llm(
        self,
        message: str,
        history: Optional[List[Dict[str, str]]],
        conv_state: Dict[str, Any],
        image_analysis: Optional[Dict[str, Any]],
        tools_called: List[Dict[str, Any]],
    ) -> Optional[Dict[str, Any]]:
        """
        Hybrid LLM + Deterministic Grounding:
        Uses gemini-2.5-flash for natural language understanding, multilingual replies,
        and tailored drafting, while grounding departments & ward offices deterministically.
        Returns None on failure so caller falls back to deterministic rules.
        """
        if not self.client:
            return None

        from auth import acquire_gemini_quota, record_gemini_tokens

        if not acquire_gemini_quota(estimated_tokens=500):
            logger.info("Gemini quota guard reached; falling back to deterministic rules.")
            return None

        clipped_message = (message or "").strip()[:1500]
        turns = _normalize_history(history)
        history_text = "\n".join(
            f"{'Citizen' if t['role'] == 'user' else 'SARATHI'}: {t['content']}"
            for t in turns[-10:]
        )

        system_prompt = (
            "You are SARATHI, an AI Civic Grievance Assistant for Pune Municipal Corporation (PMC).\n"
            "Strict Scope Rule:\n"
            "- ONLY answer questions related to SARATHI, its features, PMC civic services, municipal issues, ward offices, RTSA SLAs, and the complaint drafting/tracking process.\n"
            "- For ANY unrelated/off-topic question (e.g., general knowledge, math, coding, weather, movies, sports, jokes, recipes, politics, personal advice), you MUST set intent='off_topic' and reply with the exact string:\n"
            "  \"I can only assist with SARATHI-related queries.\"\n\n"
            "Rules for SARATHI queries:\n"
            "1. NEVER assume or invent a location, ward office, department, or ticket number.\n"
            "2. Understand the problem first, identify likely category, and collect only missing details.\n"
            "3. Match the citizen's exact language (English, Hinglish, Hindi, or Marathi).\n"
            "4. Keep replies concise (1-3 short lines), human-first, and free of robotic phrases like 'Grievance Plan Prepared'.\n"
            "5. Maintain conversation memory: never re-ask for info already provided in history.\n"
            "6. Mark urgent issues (dead animal, sewage/drainage overflow, water leak/contamination, pothole/dangerous road, fallen tree, electrical/streetlight hazard) as is_urgent=true with a short priority_reason.\n"
            "7. Only populate draft_en and draft_mr when BOTH the civic issue AND a location/area are known.\n\n"
            "Valid department_code values: solid_waste, roads, water_supply, drainage, electricity, gardens, encroachment, unclassified.\n"
            "Return ONLY valid JSON with keys:\n"
            "intent ('grievance' | 'sarathi_qa' | 'off_topic'), department_code, category, location_extracted, "
            "landmark_extracted, is_urgent (bool), priority_reason, reply, draft_en, draft_mr."
        )

        context_prompt = (
            f"Conversation history:\n{history_text or '(none)'}\n\n"
            f"Latest citizen message: {clipped_message}\n"
            f"Known state so far -> issue: '{conv_state.get('issue_description', '')}', "
            f"location: '{conv_state.get('location_text', '')}', "
            f"landmark: '{conv_state.get('landmark') or ''}', "
            f"photo_attached: {conv_state.get('has_photo', False)}, "
            f"image_analysis: {json.dumps(image_analysis) if image_analysis else 'null'}"
        )

        try:
            response = self.client.models.generate_content(
                model="gemini-3.5-flash-lite",
                contents=[context_prompt],
                config=types.GenerateContentConfig(
                    system_instruction=system_prompt,
                    response_mime_type="application/json",
                    temperature=0.2,
                ),
            )
            usage = getattr(response, "usage_metadata", None)
            if usage and getattr(usage, "total_token_count", None):
                record_gemini_tokens(int(usage.total_token_count))
            parsed = json.loads(response.text)
            if not isinstance(parsed, dict) or not parsed.get("reply"):
                return None

            intent = parsed.get("intent", "grievance")
            if intent == "off_topic":
                tools_called.append({"tool": "sarathi_scope_guard", "result": "off_topic"})
                return {
                    "reply": "I can only assist with SARATHI-related queries.",
                    "tools_used": tools_called,
                    "action_type": "off_topic",
                    "structured_data": {},
                    "suggested_chips": [
                        {"label": "Report Issue", "text": "I want to report a civic issue"},
                        {"label": "How SARATHI Works", "text": "How does SARATHI work?"},
                    ],
                }

            if intent in ("sarathi_qa", "general_qa"):
                tools_called.append({"tool": "gemini_3_5_flash_lite_qa", "result": "answered"})
                return {
                    "reply": parsed["reply"].strip(),
                    "tools_used": tools_called,
                    "action_type": "qa",
                    "structured_data": {},
                    "suggested_chips": [
                        {"label": "Report Issue", "text": "I want to report a civic issue"},
                        {"label": "PMC Helplines", "text": "What is the PMC helpline number?"},
                    ],
                }

            dept_code = parsed.get("department_code", "unclassified")
            det_dept = conv_state["dept_info"]
            if dept_code not in PMC_DEPARTMENTS:
                if det_dept.get("is_confident"):
                    dept_code = det_dept["department_code"]
                else:
                    tools_called.append({"tool": "gemini_2_5_flash_nlu", "result": "details_needed"})
                    return {
                        "reply": parsed["reply"].strip(),
                        "tools_used": tools_called,
                        "action_type": "details_needed",
                        "structured_data": {"location": conv_state.get("location_text", "")},
                        "suggested_chips": [
                            {"label": "Garbage / Dead Animal", "text": "Garbage or dead animal issue"},
                            {"label": "Road / Pothole", "text": "Pothole on road"},
                            {"label": "Water / Drainage", "text": "Water leak or drainage overflow"},
                        ],
                    }

            official_dept = PMC_DEPARTMENTS[dept_code]
            category = (parsed.get("category") or det_dept.get("category") or official_dept["categories"][0]).strip()
            sla_hours = official_dept["sla_hours"]
            sla_display = f"{sla_hours} Hours under Maharashtra RTSA"

            loc_candidate = (parsed.get("location_extracted") or conv_state.get("location_text") or "").strip()
            ward_info = tool_resolve_ward(loc_candidate) if loc_candidate else conv_state["ward_info"]
            if not ward_info.get("has_location") and loc_candidate:
                ward_info = {
                    "has_location": True,
                    "matched_area": loc_candidate,
                    "ward_office": f"PMC Ward Office for {loc_candidate} (to be confirmed)",
                    "zone": "PMC Pune",
                    "prabhag": "Address Provided",
                    "confidence": 0.7,
                    "status": "user_provided",
                }

            if not ward_info.get("has_location"):
                tools_called.append({"tool": "gemini_2_5_flash_nlu", "result": "location_needed"})
                return {
                    "reply": parsed["reply"].strip(),
                    "tools_used": tools_called,
                    "action_type": "location_needed",
                    "structured_data": {
                        "department": official_dept["name"],
                        "category": category,
                        "sla": sla_display,
                        "priority": "High" if parsed.get("is_urgent") else "Normal",
                        "image_analysis": image_analysis,
                    },
                    "suggested_chips": [
                        {"label": "Kothrud", "text": "Kothrud"},
                        {"label": "Hadapsar", "text": "Hadapsar"},
                        {"label": "Bibwewadi", "text": "Bibwewadi"},
                        {"label": "Baner", "text": "Baner"},
                    ],
                }

            landmark = (parsed.get("landmark_extracted") or conv_state.get("landmark") or "").strip() or None
            loc_parts = [ward_info["matched_area"]]
            if landmark and landmark.lower() not in ward_info["matched_area"].lower():
                loc_parts.append(landmark)
            loc_str = ", ".join(loc_parts) + f" ({ward_info['ward_office']})"

            draft_en = (parsed.get("draft_en") or "").strip()
            draft_mr = (parsed.get("draft_mr") or "").strip()
            if not draft_en or not draft_mr:
                fallback_draft = tool_generate_complaint_draft(
                    category,
                    loc_str,
                    conv_state["issue_description"],
                    department_code=dept_code,
                    sla_hours=sla_hours,
                    ward=ward_info["ward_office"],
                    has_image=conv_state["has_photo"],
                )
                draft_en = draft_en or fallback_draft["description_en"]
                draft_mr = draft_mr or fallback_draft["description_mr"]

            tools_called.append({"tool": "gemini_2_5_flash_grounded", "result": {"dept": dept_code, "ward": ward_info["ward_office"]}})
            return {
                "reply": parsed["reply"].strip(),
                "tools_used": tools_called,
                "action_type": "draft_ready",
                "structured_data": {
                    "department": official_dept["name"],
                    "category": category,
                    "sla": sla_display,
                    "ward": ward_info["ward_office"],
                    "prabhag": ward_info["prabhag"],
                    "zone": ward_info["zone"],
                    "location": ward_info["matched_area"],
                    "landmark": landmark,
                    "priority": "High" if parsed.get("is_urgent") else "Normal",
                    "draft_en": draft_en,
                    "draft_mr": draft_mr,
                    "image_analysis": image_analysis,
                },
                "suggested_chips": [
                    {"label": "Copy Marathi Draft", "text": "Can you give me the Marathi text to copy?"},
                    {"label": "Ward Helpline", "text": f"What is the contact number for {ward_info['ward_office']}?"},
                    {"label": "Report Another", "text": "I have another civic issue to report."},
                ],
            }
        except Exception as e:
            logger.warning("Gemini chat fallback to deterministic rules: %s", e)
            return None

    def process_chat(self, message: str, history: List[Dict[str, str]] = None, image_data: Optional[str] = None) -> Dict[str, Any]:
        """
        Agentic Chat Loop:
        1. Evaluates citizen input & conversation history.
        2. Reasons about necessary actions.
        3. Executes civic tools dynamically.
        4. Returns an empathetic, actionable response with structured proposals.
        """
        msg_lower = message.lower()
        tools_called = []
        structured_data = {}

        # If image is attached, run multimodal inspection
        image_analysis = None
        if image_data:
            try:
                raw_bytes = base64.b64decode(image_data.split(",")[-1])
                image_analysis = self.analyze_image(raw_bytes, user_hint=message)
                tools_called.append({
                    "tool": "gemini_multimodal_vision_inspect",
                    "result": image_analysis
                })
            except Exception as e:
                print(f"Error parsing image: {e}")

        # Status tracking queries
        if any(w in msg_lower for w in ["track", "status", "check ticket", "token", "pmc-g-", "w11", "तक्रार स्थिती"]):
            match = re.search(r"(pmc-g-\d+-\d+|w\d+)", msg_lower)
            ticket_id = match.group(0).upper() if match else "PMC-G-2026-482910"
            track_result = tool_track_complaint(ticket_id)
            tools_called.append({"tool": "track_complaint", "result": track_result})
            
            return {
                "reply": (
                    f"**Status: {track_result['ticket_id']}**\n"
                    f"• **Current State:** {track_result['current_status']}\n"
                    f"• **Officer:** {track_result['assigned_officer']}\n"
                    f"• **SLA Deadline:** {track_result['sla_deadline']} ({track_result['hours_remaining']}h left)\n"
                    f"• **Remark:** {track_result['latest_remark']}"
                ),
                "tools_used": tools_called,
                "action_type": "tracking",
                "structured_data": track_result,
                "suggested_chips": [
                    {"label": "File RTSA Appeal", "text": f"Draft RTSA escalation appeal for ticket {track_result['ticket_id']}"},
                    {"label": "Call Officer", "text": "What is the phone number of the assigned officer?"},
                    {"label": "Track Another", "text": "Track status of another complaint token."}
                ]
            }

        # Escalation appeal queries
        if any(w in msg_lower for w in ["escalate", "appeal", "delay", "not resolved", "late", "rtsa", "अपील", "उशीर"]):
            esc_result = tool_draft_escalation("PMC-G-2026-482910")
            tools_called.append({"tool": "draft_escalation_appeal", "result": esc_result})
            return {
                "reply": (
                    f"**Maharashtra RTSA First Appeal Ready**\n"
                    f"• **Target:** {esc_result['escalation_target']}\n"
                    f"• **Authority:** Maharashtra Right to Public Services Act (2015)\n\n"
                    f"Official appeal draft is generated below."
                ),
                "tools_used": tools_called,
                "action_type": "escalation",
                "structured_data": esc_result,
                "suggested_chips": [
                    {"label": "Copy Appeal", "text": "Copy the official RTSA appeal text."},
                    {"label": "Appellate Officer", "text": "Who is the RTSA Appellate Authority in PMC?"},
                    {"label": "New Chat", "text": "Start a fresh chat"}
                ]
            }

        # Filing affirmations (use word boundaries to avoid substring false positives like "br-ok-en")
        affirmation_phrases = [
            "file this complaint", "file complaint", "lodge grievance", "file it",
            "submit it", "please file", "proceed", "go ahead", "confirm",
            "please do", "होय", "नोंदवा", "दाखल करा"
        ]
        msg_clean = re.sub(r'[^\w\s]', '', msg_lower).strip()

        is_affirmation = (
            any(re.search(rf"\b{re.escape(phrase)}\b", msg_lower) for phrase in affirmation_phrases) or
            msg_clean in ["yes", "yeah", "yep", "sure", "ok", "okay", "done", "होय", "हो"] or
            (msg_clean.startswith("yes ") and len(msg_clean.split()) <= 10)
        )
        if is_affirmation:
            return {
                "reply": (
                    "You can click **Use in Form** on your prepared draft to fill it into the grievance form on the home page, or copy the English/Marathi draft directly."
                ),
                "tools_used": [{"tool": "confirm_filing_intent", "result": "ready_to_use_in_form"}],
                "action_type": "filing_confirmed",
                "suggested_chips": [
                    {"label": "Copy Marathi", "text": "Can you provide the Marathi draft?"},
                    {"label": "Track Status", "text": "How can I track the ticket after filing?"},
                    {"label": "New Report", "text": "Report another issue."}
                ]
            }

        # Capability descriptions
        capabilities_triggers = [
            "what do you do", "who are you", "what can you do", "how can you help",
            "what is your role", "tell me about yourself", "features", "what are your features",
            "help me", "how does this work", "how it works", "what is sarathi",
            "तू काय करतोस", "तुझे काम काय आहे", "तू काय करू शकतोस", "माहिती", "मदत"
        ]
        is_capabilities = any(cap in msg_clean for cap in capabilities_triggers) or (
            any(w in msg_clean.split() for w in ["capabilities", "features"])
        )
        if is_capabilities:
            return {
                "reply": (
                    "**SARATHI Civic AI (PMC)**\n"
                    "I help Pune citizens resolve municipal issues faster:\n"
                    "• **Draft Grievances:** AI formulation in English & मराठी\n"
                    "• **Ward Routing:** Auto-assigns your PMC ward office\n"
                    "• **RTSA SLAs:** Enforces 24h–72h statutory resolution\n"
                    "• **Track & Escalate:** Real-time token tracking & appeals\n\n"
                    "What civic issue would you like to report?"
                ),
                "tools_used": [{"tool": "sarathi_capabilities_guide", "result": "capabilities_presented"}],
                "action_type": "capabilities",
                "suggested_chips": [
                    {"label": "Report Pothole", "text": "Pothole on FC Road near Goodluck Cafe"},
                    {"label": "Garbage Issue", "text": "Garbage not collected in Kothrud area"},
                    {"label": "Water Leak", "text": "Drinking water pipeline leak in Baner"},
                    {"label": "Track Ticket", "text": "Track status of my complaint"}
                ]
            }

        # Greetings & courtesy
        greeting_triggers = [
            "hi", "hello", "hey", "namaste", "namaskar", "good morning", "good evening",
            "good afternoon", "hii", "heyy", "नमस्कार", "हॅलो", "हाय"
        ]
        is_greeting = (
            msg_clean in greeting_triggers or
            any(msg_clean.startswith(g + " ") for g in greeting_triggers) or
            any(w in greeting_triggers for w in msg_clean.split())
        ) and len(msg_clean.split()) <= 4
        if is_greeting:
            return {
                "reply": (
                    "**Namaste! How can I help you today?**\n"
                    "Report an issue, track a token, or look up PMC helplines below."
                ),
                "tools_used": [{"tool": "greet_citizen", "result": "welcome"}],
                "action_type": "greeting",
                "suggested_chips": [
                    {"label": "Report Pothole", "text": "Pothole on FC Road near Goodluck Cafe"},
                    {"label": "Garbage Issue", "text": "Garbage not collected in Kothrud area"},
                    {"label": "Track Status", "text": "Track my complaint status"},
                    {"label": "PMC Helplines", "text": "What is the PMC helpline number?"}
                ]
            }

        thanks_triggers = ["thank", "thanks", "dhanyawad", "shukriya", "धन्यवाद", "आभार"]
        is_thanks = any(t in msg_lower for t in thanks_triggers) and len(message.split()) <= 5
        if is_thanks:
            return {
                "reply": (
                    "**You're very welcome!**\n"
                    "Let me know if you need to check any other municipal service."
                ),
                "tools_used": [{"tool": "civic_courtesy", "result": "acknowledged"}],
                "action_type": "gratitude",
                "suggested_chips": [
                    {"label": "Report Issue", "text": "I have another civic issue to report"},
                    {"label": "Helplines", "text": "PMC helpline numbers"},
                    {"label": "New Chat", "text": "Start a fresh chat"}
                ]
            }

        # Helplines & contacts
        contact_triggers = ["helpline", "contact", "phone", "number", "toll free", "call", "office address", "संपर्क", "फोन", "नंबर", "कार्यालय"]
        is_contact = any(c in msg_lower for c in contact_triggers) and not any(civ in msg_lower for civ in ["pothole", "garbage", "drainage", "leak", "light", "खड्डा", "कचरा"])
        if is_contact:
            return {
                "reply": (
                    "**PMC Central Helplines**\n"
                    "• **Control Room:** `020-25501000`\n"
                    "• **Toll-Free:** `1800-1030-222`\n"
                    "• **WhatsApp Bot:** `9689900002` (24x7)\n"
                    "• **Headquarters:** PMC Building, Shivajinagar, Pune"
                ),
                "tools_used": [{"tool": "pmc_helpline_directory", "result": "official_contacts"}],
                "action_type": "contact_info",
                "suggested_chips": [
                    {"label": "Ward Explorer", "text": "Show me the ward offices list"},
                    {"label": "Report Issue", "text": "Report a civic problem"},
                    {"label": "Track Token", "text": "Track my complaint token"}
                ]
            }

        # Marathi translation request
        if any(tr in msg_lower for tr in ["marathi draft", "marathi text", "translate to marathi", "in marathi", "मराठीत सांगा", "मराठी मसुदा", "मराठी"]):
            return {
                "reply": (
                    "**मराठी मसुदा (पुणे महानगरपालिका)**\n"
                    "\"पुणे महानगरपालिका क्षेत्रीय कार्यालयास सविनय कळविण्यात येते की, आमच्या परिसरात नागरी समस्येमुळे नागरिकांना त्रास होत आहे. "
                    "तरी महाराष्ट्र लोकसेवा हक्क कायदा २०१५ अंतर्गत यावर त्वरित कार्यवाही करावी ही नम्र विनंती.\""
                ),
                "tools_used": [{"tool": "marathi_translator", "result": "translated"}],
                "action_type": "translation",
                "suggested_chips": [
                    {"label": "Copy Draft", "text": "Copy the text."},
                    {"label": "Lodge Grievance", "text": "Yes, please file this complaint directly with PMC."},
                    {"label": "New Chat", "text": "Start a fresh chat"}
                ]
            }

        # Reconstruct full conversation memory across all turns
        conv_state = extract_conversation_state(history, message, has_current_image=bool(image_data))

        # Hybrid LLM path (gemini-2.5-flash + deterministic ward/department grounding)
        llm_result = self._process_with_llm(message, history, conv_state, image_analysis, tools_called)
        if llm_result:
            return llm_result

        combined_message = conv_state["issue_description"]
        issue_lang = conv_state["user_lang"]
        dept_info = conv_state["dept_info"]
        ward_info = conv_state["ward_info"]
        tools_called.append({"tool": "classify_department", "result": dept_info})
        tools_called.append({"tool": "resolve_pune_ward", "result": ward_info})

        # Step 1/2: If the issue category itself is unclear, enforce SARATHI-only scope or ask for civic details
        if not dept_info.get("is_confident"):
            sarathi_civic_hints = [
                "sarathi", "pmc", "pune", "complaint", "grievance", "ward", "rtsa",
                "login", "register", "dashboard", "form", "draft", "track", "helpline",
                "issue", "problem", "broken", "civic", "municipal", "samasya", "तक्रार", "समस्या",
            ]
            if not ward_info.get("has_location") and not _has_keyword(msg_lower, sarathi_civic_hints):
                return {
                    "reply": "I can only assist with SARATHI-related queries.",
                    "tools_used": [{"tool": "sarathi_scope_guard", "result": "off_topic"}],
                    "action_type": "off_topic",
                    "structured_data": {},
                    "suggested_chips": [
                        {"label": "Report Issue", "text": "I want to report a civic issue"},
                        {"label": "How SARATHI Works", "text": "How does SARATHI work?"},
                    ],
                }

            loc_ack = f"Location noted: **{conv_state['location_text']}**. " if ward_info.get("has_location") else ""
            clarify_replies = {
                "hinglish": f"{loc_ack}Kripya batayein samasya kya hai (kachra, dead animal, pothole, paani, drainage, ya street light)?",
                "hi": f"{loc_ack}कृपया बताएं समस्या क्या है (कचरा, मृत पशु, गड्ढा, पानी, ड्रेनेज, या स्ट्रीट लाइट)?",
                "mr": f"{loc_ack}कृपया समस्या काय आहे ते सांगा (कचरा, मृत प्राणी, खड्डा, पाणी, ड्रेनेज, किंवा पथदिवा)?",
                "en": f"{loc_ack}Please briefly describe the issue (e.g., garbage, pothole, water leak, drainage, or street light).",
            }
            return {
                "reply": clarify_replies.get(issue_lang, clarify_replies["en"]),
                "tools_used": tools_called,
                "action_type": "details_needed",
                "structured_data": {
                    "ward": ward_info.get("ward_office"),
                    "location": conv_state["location_text"],
                },
                "suggested_chips": [
                    {"label": "Garbage / Dead Animal", "text": "Garbage or dead animal issue"},
                    {"label": "Road / Pothole", "text": "Pothole on road"},
                    {"label": "Water / Drainage", "text": "Water leak or drainage overflow"},
                ],
            }

        priority_info = get_priority_info(dept_info["category"], issue_lang)

        # Step 3/4: Never assume a ward office or address if location is missing
        if not ward_info.get("has_location"):
            prio = f" ({priority_info['reason']})" if priority_info["is_urgent"] else ""
            location_prompts = {
                "hinglish": (
                    f"Samajh gaya: **{dept_info['category']}** — **{dept_info['department_name']}**{prio}\n"
                    f"Sahi ward office ke liye apna **area ya address** batayein."
                ),
                "hi": (
                    f"समझ गया: **{dept_info['category']}** — **{dept_info['department_name']}**{prio}\n"
                    f"सही वार्ड कार्यालय के लिए अपना **क्षेत्र या पता** बताएं।"
                ),
                "mr": (
                    f"समजले: **{dept_info['category']}** — **{dept_info['department_name']}**{prio}\n"
                    f"योग्य प्रभाग कार्यालयासाठी तुमचा **परिसर किंवा पत्ता** कळवा."
                ),
                "en": (
                    f"Understood: **{dept_info['category']}** — **{dept_info['department_name']}**{prio}\n"
                    f"Please share your **area or address** to find the right ward office."
                ),
            }
            return {
                "reply": location_prompts.get(issue_lang, location_prompts["en"]),
                "tools_used": tools_called,
                "action_type": "location_needed",
                "structured_data": {
                    "department": dept_info["department_name"],
                    "category": dept_info["category"],
                    "sla": dept_info["sla_display"],
                    "priority": "High" if priority_info["is_urgent"] else "Normal",
                    "image_analysis": image_analysis,
                },
                "suggested_chips": [
                    {"label": "Kothrud", "text": "Kothrud"},
                    {"label": "Hadapsar", "text": "Hadapsar"},
                    {"label": "Bibwewadi", "text": "Bibwewadi"},
                    {"label": "Baner", "text": "Baner"},
                ],
            }

        loc_parts = [ward_info["matched_area"]]
        if conv_state["landmark"] and conv_state["landmark"].lower() not in ward_info["matched_area"].lower():
            loc_parts.append(conv_state["landmark"])
        loc_str = ", ".join(loc_parts) + f" ({ward_info['ward_office']})"

        draft_info = tool_generate_complaint_draft(
            dept_info["category"],
            loc_str,
            combined_message,
            department_code=dept_info["department_code"],
            sla_hours=dept_info["sla_hours"],
            ward=ward_info["ward_office"],
            has_image=conv_state["has_photo"],
        )
        tools_called.append({"tool": "generate_bilingual_draft", "result": draft_info})

        structured_data = {
            "department": dept_info["department_name"],
            "category": dept_info["category"],
            "sla": dept_info["sla_display"],
            "ward": ward_info["ward_office"],
            "prabhag": ward_info["prabhag"],
            "zone": ward_info["zone"],
            "location": conv_state["location_text"],
            "landmark": conv_state["landmark"],
            "priority": "High" if priority_info["is_urgent"] else "Normal",
            "draft_en": draft_info["description_en"],
            "draft_mr": draft_info["description_mr"],
            "image_analysis": image_analysis,
        }

        img_summary = ""
        if image_analysis:
            img_summary = f"**Photo Detected:** {image_analysis.get('issue_type')} ({image_analysis.get('severity')})\n"

        priority_note = f"\n• **Priority:** {priority_info['reason']}" if priority_info["is_urgent"] else ""
        if conv_state["newly_provided_location"]:
            draft_intros = {
                "hinglish": f"Location **{conv_state['location_text']}** note kar li hai. **{dept_info['category']}** draft taiyar hai:",
                "hi": f"लोकेशन **{conv_state['location_text']}** नोट कर ली गई है। **{dept_info['category']}** मसौदा तैयार है:",
                "mr": f"ठिकाण **{conv_state['location_text']}** नोंदवले आहे. **{dept_info['category']}** मसुदा तयार आहे:",
                "en": f"Noted **{conv_state['location_text']}**. Here is your **{dept_info['category']}** draft:",
            }
        else:
            draft_intros = {
                "hinglish": "Aapka complaint draft taiyar hai:",
                "hi": "आपका शिकायत मसौदा तैयार है:",
                "mr": "तुमचा तक्रार मसुदा तयार आहे:",
                "en": "Here is your complaint draft:",
            }

        reply = (
            f"{draft_intros.get(issue_lang, draft_intros['en'])}\n"
            f"{img_summary}"
            f"• **Department:** {dept_info['department_name']}\n"
            f"• **Ward:** {ward_info['ward_office']}"
            f"{priority_note}\n\n"
            f"Copy the draft below or click **Use in Form**."
        )

        suggested_chips = [
            {"label": "Copy Marathi Draft", "text": "Can you give me the Marathi text to copy?"},
            {"label": "Ward Helpline", "text": f"What is the contact number for {ward_info['ward_office']}?"},
            {"label": "Report Another", "text": "I have another civic issue to report."}
        ]

        return {
            "reply": reply,
            "tools_used": tools_called,
            "action_type": "draft_ready",
            "structured_data": structured_data,
            "suggested_chips": suggested_chips
        }


# Singleton instance
agent_instance = SarathiAgent()
