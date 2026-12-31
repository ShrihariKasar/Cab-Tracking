"""Comprehensive curated directory covering ALL major Pune & PCMC areas, IT parks,
landmarks, transit hubs, malls, hospitals, colleges, industrial zones, and corporate offices.
Used alongside Ola Maps Autocomplete + Photon + Nominatim India + ArcGIS India for 0ms local accuracy.
"""

# Format: (display_name, latitude, longitude, category, keywords)
PUNE_PLACES: list[tuple[str, float, float, str, str]] = [
    # --- Central Pune (Peths, Deccan, Shivajinagar, Camp) ---
    ("Shivajinagar, Pune, Maharashtra, 411005", 18.5308, 73.8475, "suburb", "shivaji nagar court metro"),
    ("Shivajinagar JM Road, Pune, Maharashtra, 411004", 18.5286, 73.8442, "road", "jangli maharaj road jm rd"),
    ("Deccan Gymkhana, Pune, Maharashtra, 411004", 18.5167, 73.8414, "suburb", "deccan bus stop goodluck"),
    ("FC Road (Fergusson College Road), Pune, Maharashtra, 411004", 18.5236, 73.8416, "road", "fc road goodluck chowk"),
    ("Prabhat Road, Deccan, Pune, Maharashtra, 411004", 18.5142, 73.8339, "road", "law college road"),
    ("Bhandarkar Road, Deccan, Pune, Maharashtra, 411004", 18.5189, 73.8325, "road", "bhandarkar institute"),
    ("Model Colony, Shivajinagar, Pune, Maharashtra, 411016", 18.5322, 73.8371, "suburb", "deep bungalow chowk"),
    ("Senapati Bapat Road (SB Road), Pune, Maharashtra, 411016", 18.5312, 73.8295, "road", "sb road icc tech park"),
    ("ICC Trade Tower, SB Road, Pune, Maharashtra, 411016", 18.5356, 73.8297, "office", "icc tech park"),
    ("Swargate, Pune, Maharashtra, 411042", 18.5018, 73.8636, "transit", "swargate st stand bus depot metro"),
    ("Sadashiv Peth, Pune, Maharashtra, 411030", 18.5089, 73.8492, "suburb", "tilak road sp college"),
    ("Narayan Peth, Pune, Maharashtra, 411030", 18.5139, 73.8497, "suburb", "alka talkies"),
    ("Shaniwar Peth, Pune, Maharashtra, 411030", 18.5194, 73.8523, "suburb", "shaniwar wada"),
    ("Shaniwar Wada, Pune, Maharashtra, 411030", 18.5195, 73.8553, "landmark", "kasba peth"),
    ("Budhwar Peth, Pune, Maharashtra, 411002", 18.5159, 73.8576, "suburb", "dagdusheth halwai ganpati"),
    ("Kasba Peth, Pune, Maharashtra, 411011", 18.5226, 73.8601, "suburb", "kasba ganpati"),
    ("Rasta Peth, Pune, Maharashtra, 411011", 18.5192, 73.8685, "suburb", "kem hospital"),
    ("Nana Peth, Pune, Maharashtra, 411002", 18.5125, 73.8673, "suburb", "nana peth"),
    ("Bhavani Peth, Pune, Maharashtra, 411042", 18.5068, 73.8698, "suburb", "timber market"),
    ("Ganj Peth, Pune, Maharashtra, 411042", 18.5051, 73.8648, "suburb", "ganj peth"),
    ("Guruwar Peth, Pune, Maharashtra, 411042", 18.5041, 73.8588, "suburb", "guruwar peth"),
    ("Somwar Peth, Pune, Maharashtra, 411011", 18.5225, 73.8691, "suburb", "somwar peth"),
    ("Mangalwar Peth, Pune, Maharashtra, 411011", 18.5256, 73.8647, "suburb", "rto pune"),
    ("Gultekdi Market Yard, Pune, Maharashtra, 411037", 18.4875, 73.8699, "market", "market yard gultekdi"),
    ("Pune Camp (MG Road), Pune, Maharashtra, 411001", 18.5122, 73.8800, "suburb", "camp mg road aurora towers"),
    ("East Street, Camp, Pune, Maharashtra, 411001", 18.5145, 73.8781, "road", "camp east street"),
    ("Pune Railway Station, Pune, Maharashtra, 411001", 18.5289, 73.8744, "transit", "pune junction railway station"),
    ("Bund Garden Road, Pune, Maharashtra, 411001", 18.5364, 73.8814, "road", "sangamwadi ruby hall"),
    ("Sangamwadi, Pune, Maharashtra, 411003", 18.5432, 73.8746, "suburb", "sangamwadi parking bus stand"),
    ("Dhole Patil Road, Pune, Maharashtra, 411001", 18.5349, 73.8782, "road", "dp road ruby hall"),
    ("Boat Club Road, Pune, Maharashtra, 411001", 18.5416, 73.8804, "road", "royal connaught"),
    ("Fatima Nagar, Pune, Maharashtra, 411013", 18.5049, 73.9024, "suburb", "fatimanagar wanowrie"),
    ("Salisbury Park, Pune, Maharashtra, 411037", 18.4945, 73.8726, "suburb", "salisbury park"),
    ("Mukund Nagar, Pune, Maharashtra, 411037", 18.4961, 73.8628, "suburb", "mukundnagar"),
    ("Tilak Road, Pune, Maharashtra, 411030", 18.5067, 73.8511, "road", "tilak rd swargate"),
    ("Law College Road, Pune, Maharashtra, 411004", 18.5179, 73.8294, "road", "ftii law college"),
    ("Erandwane, Pune, Maharashtra, 411004", 18.5094, 73.8331, "suburb", "nal stop karve road"),
    ("Karve Road (Nal Stop), Pune, Maharashtra, 411004", 18.5072, 73.8292, "transit", "nal stop metro"),
    ("Parvati, Pune, Maharashtra, 411009", 18.4961, 73.8492, "suburb", "parvati hill"),
    ("Sahakarnagar, Pune, Maharashtra, 411009", 18.4879, 73.8528, "suburb", "sahakar nagar"),
    ("Padmavati, Pune, Maharashtra, 411009", 18.4809, 73.8562, "suburb", "padmavati"),

    # --- East Pune (Koregaon Park, Ghorpadi, Mundhwa, Hadapsar, Magarpatta, Kharadi, Viman Nagar, Wagholi) ---
    ("IT InfraHub Technologies Private Limited, Aseem Commercial Spaces, Pingale Wasti, Koregaon Park Annexe, Ghorpadi, Mundhwa, Pune, Maharashtra, 411036", 18.5297897, 73.9066615, "office", "it infrahub infrahub technologies aseem commercial spaces pingale wasti laxmi park passport office ghorpadi mundhwa kp annexe"),
    ("Aseem Commercial Spaces, Ghorpadi Mundhwa Road, Koregaon Park Annexe, Pune, Maharashtra, 411036", 18.5297897, 73.9066615, "office", "aseem commercial spaces near new passport office laxmi park"),
    ("Koregaon Park, Pune, Maharashtra, 411001", 18.5362, 73.8940, "suburb", "kp north main road lane 1 2 3 4 5 6 7"),
    ("Koregaon Park Annexe, Mundhwa, Pune, Maharashtra, 411036", 18.5331, 73.9073, "suburb", "kp annexe pingale wasti"),
    ("Ghorpadi, Pune, Maharashtra, 411001", 18.5236, 73.8902, "suburb", "ghorpadi gaon bfc road"),
    ("Ghorpadi Mundhwa Road, Pune, Maharashtra, 411036", 18.5305, 73.9082, "road", "ghorpadi mundhwa rd army sports institute"),
    ("Mundhwa, Pune, Maharashtra, 411036", 18.5316, 73.9301, "suburb", "mundhwa chowk keshav nagar"),
    ("Keshav Nagar, Mundhwa, Pune, Maharashtra, 411036", 18.5345, 73.9502, "suburb", "keshavnagar manjari"),
    ("Manjari Budruk, Pune, Maharashtra, 412307", 18.5197, 73.9721, "suburb", "manjari"),
    ("Hadapsar, Pune, Maharashtra, 411028", 18.5089, 73.9260, "suburb", "hadapsar gadital bus stand"),
    ("Magarpatta Cybercity, Hadapsar, Pune, Maharashtra, 411013", 18.5158, 73.9272, "office", "magarpatta city main gate cybercity pentagon tower"),
    ("Amanora Park Town, Hadapsar, Pune, Maharashtra, 411028", 18.5195, 73.9349, "suburb", "amanora mall town centre"),
    ("SP Infocity, Phursungi, Hadapsar, Pune, Maharashtra, 412308", 18.4979, 73.9554, "office", "sp infocity phursungi"),
    ("Phursungi, Pune, Maharashtra, 412308", 18.4876, 73.9636, "suburb", "fursungi"),
    ("Loni Kalbhor, Pune, Maharashtra, 412201", 18.4864, 74.0204, "suburb", "mit adt university loni"),
    ("Uruli Kanchan, Pune, Maharashtra, 412202", 18.4926, 74.1292, "suburb", "uruli kanchan"),
    ("Kalyani Nagar, Pune, Maharashtra, 411006", 18.5463, 73.9033, "suburb", "kalyani nagar central avenue gold adlabs"),
    ("Yerawada, Pune, Maharashtra, 411006", 18.5529, 73.8797, "suburb", "yerwada gunjan chowk shastri nagar"),
    ("Business Bay, Yerawada, Pune, Maharashtra, 411006", 18.5519, 73.8935, "office", "business bay airport road"),
    ("Commerzone IT Park, Yerawada, Pune, Maharashtra, 411006", 18.5601, 73.8828, "office", "commerzone yerwada"),
    ("Viman Nagar, Pune, Maharashtra, 411014", 18.5679, 73.9143, "suburb", "viman nagar phoenix marketcity symbiosis"),
    ("Phoenix Marketcity, Viman Nagar, Pune, Maharashtra, 411014", 18.5621, 73.9168, "mall", "phoenix mall viman nagar"),
    ("Pune International Airport (PNQ), Lohegaon, Pune, Maharashtra, 411032", 18.5822, 73.9197, "transit", "pune airport lohegaon pnq"),
    ("Lohegaon, Pune, Maharashtra, 411047", 18.5993, 73.9242, "suburb", "lohegaon dy patil porwal road"),
    ("Porwal Road, Lohegaon, Pune, Maharashtra, 411047", 18.6064, 73.9168, "road", "kutwal colony zudio lohegaon"),
    ("Dhanori, Pune, Maharashtra, 411015", 18.5948, 73.8947, "suburb", "dhanori jakat naka"),
    ("Tingre Nagar, Pune, Maharashtra, 411015", 18.5795, 73.8927, "suburb", "tingre nagar"),
    ("Vishrantwadi, Pune, Maharashtra, 411015", 18.5724, 73.8781, "suburb", "vishrantwadi chowk"),
    ("Wadgaon Sheri, Pune, Maharashtra, 411014", 18.5553, 73.9242, "suburb", "vadgaon sheri somnath nagar"),
    ("Chandan Nagar, Pune, Maharashtra, 411014", 18.5612, 73.9301, "suburb", "chandannagar bypass"),
    ("Kharadi, Pune, Maharashtra, 411014", 18.5515, 73.9417, "suburb", "kharadi bypass"),
    ("EON IT Park, Kharadi, Pune, Maharashtra, 411014", 18.5515, 73.9510, "office", "eon free zone kharadi"),
    ("World Trade Center (WTC), Kharadi, Pune, Maharashtra, 411014", 18.5522, 73.9498, "office", "wtc kharadi"),
    ("Gera Commerzone, Kharadi, Pune, Maharashtra, 411014", 18.5542, 73.9554, "office", "gera commerzone"),
    ("Wagholi, Pune, Maharashtra, 412207", 18.5808, 73.9787, "suburb", "wagholi kesnand phata bakori"),
    ("Bakori Phata, Wagholi, Pune, Maharashtra, 412207", 18.5858, 73.9979, "suburb", "bakori wagholi"),
    ("Kharadi South Main Road, Pune, Maharashtra, 411014", 18.5458, 73.9452, "road", "zest kharadi"),
    ("Ranjangaon MIDC, Pune, Maharashtra, 412220", 18.7582, 74.2435, "industrial", "ranjangaon midc"),

    # --- West Pune (Kothrud, Bavdhan, Baner, Balewadi, Aundh, Wakad, Hinjawadi, Sus, Mahalunge) ---
    ("Kothrud, Pune, Maharashtra, 411038", 18.5074, 73.8077, "suburb", "kothrud karve statue depot"),
    ("Vanaz Metro Station, Kothrud, Pune, Maharashtra, 411038", 18.5106, 73.8042, "transit", "vanaz kothrud metro"),
    ("Paud Road, Kothrud, Pune, Maharashtra, 411038", 18.5082, 73.8165, "road", "mit college paud rd"),
    ("Karve Nagar, Pune, Maharashtra, 411052", 18.4918, 73.8213, "suburb", "karvenagar cummins college"),
    ("Warje, Pune, Maharashtra, 411058", 18.4865, 73.7968, "suburb", "warje malwadi flyover"),
    ("Bavdhan, Pune, Maharashtra, 411021", 18.5135, 73.7795, "suburb", "bavdhan chandani chowk nda"),
    ("Chandani Chowk, Bavdhan, Pune, Maharashtra, 411021", 18.5081, 73.7779, "landmark", "chandni chowk"),
    ("Bhugaon, Pune, Maharashtra, 412115", 18.5015, 73.7392, "suburb", "bhugaon manas lake"),
    ("Pirangut, Pune, Maharashtra, 412115", 18.5103, 73.6844, "suburb", "pirangut midc"),
    ("Pashan, Pune, Maharashtra, 411021", 18.5415, 73.7925, "suburb", "pashan sus road iiser"),
    ("Sus Gaon, Pune, Maharashtra, 411021", 18.5453, 73.7574, "suburb", "sus"),
    ("Mahalunge, Pune, Maharashtra, 411045", 18.5675, 73.7495, "suburb", "mahalunge balewadi stadium"),
    ("Aundh, Pune, Maharashtra, 411007", 18.5580, 73.8075, "suburb", "aundh parihar chowk breman chowk"),
    ("University Circle (SPPU), Pune, Maharashtra, 411007", 18.5529, 73.8271, "landmark", "savitribai phule pune university ganeshkhind"),
    ("Baner, Pune, Maharashtra, 411045", 18.5590, 73.7868, "suburb", "baner road pan card club"),
    ("Baner High Street, Pune, Maharashtra, 411045", 18.5664, 73.7732, "road", "baner high street"),
    ("Balewadi, Pune, Maharashtra, 411045", 18.5760, 73.7798, "suburb", "balewadi high street stadium"),
    ("Wakad, Pune, Maharashtra, 411057", 18.5987, 73.7611, "suburb", "wakad datta mandir road bhumkar chowk"),
    ("Bhumkar Chowk, Wakad, Pune, Maharashtra, 411057", 18.6061, 73.7512, "landmark", "bhumkar chowk"),
    ("Kaspate Wasti, Wakad, Pune, Maharashtra, 411057", 18.5978, 73.7530, "suburb", "kaspate wasti"),
    ("Hinjawadi Phase 1, Pune, Maharashtra, 411057", 18.5913, 73.7389, "office", "hinjewadi phase 1 rajiv gandhi infotech park infosys wipro"),
    ("Hinjawadi Phase 2, Pune, Maharashtra, 411057", 18.5872, 73.7294, "office", "hinjewadi phase 2 wipro circle"),
    ("Hinjawadi Phase 3, Pune, Maharashtra, 411057", 18.5806, 73.6881, "office", "hinjewadi phase 3 megapolis tcs tech mahindra"),
    ("Maan Village, Hinjawadi, Pune, Maharashtra, 411057", 18.5741, 73.7192, "suburb", "maan hinjawadi"),
    ("Marunji, Hinjawadi, Pune, Maharashtra, 411057", 18.6075, 73.7204, "suburb", "marunji life republic"),
    ("Punawale, Pune, Maharashtra, 411033", 18.6289, 73.7336, "suburb", "punawale"),
    ("Tathawade, Pune, Maharashtra, 411033", 18.6186, 73.7489, "suburb", "tathawade dange chowk"),
    ("Dange Chowk, Tathawade, Pune, Maharashtra, 411033", 18.6132, 73.7652, "landmark", "dange chowk"),

    # --- PCMC (Pimpri-Chinchwad, Akurdi, Nigdi, Bhosari, Moshi, Chakan, Talegaon) ---
    ("Pimpri, Pimpri-Chinchwad, Maharashtra, 411018", 18.6298, 73.7997, "suburb", "pimpri finolex chowk camp market"),
    ("Sant Tukaram Nagar Metro, Pimpri, Maharashtra, 411018", 18.6212, 73.8110, "transit", "sant tukaram nagar"),
    ("Kasarwadi, Pimpri-Chinchwad, Maharashtra, 411034", 18.6095, 73.8178, "suburb", "nashik phata kasarwadi"),
    ("Dapodi, Pune, Maharashtra, 411012", 18.5844, 73.8313, "suburb", "dapodi"),
    ("Khadki (Kirkee), Pune, Maharashtra, 411003", 18.5670, 73.8482, "suburb", "khadki railway station"),
    ("Bopodi, Pune, Maharashtra, 411020", 18.5681, 73.8318, "suburb", "bopodi"),
    ("Pimple Saudagar, Pimpri-Chinchwad, Maharashtra, 411027", 18.5987, 73.7978, "suburb", "pimple saudagar kokane chowk"),
    ("Pimple Nilakh, Pimpri-Chinchwad, Maharashtra, 411027", 18.5819, 73.7885, "suburb", "pimple nilakh"),
    ("Pimple Gurav, Pimpri-Chinchwad, Maharashtra, 411061", 18.5861, 73.8175, "suburb", "pimple gurav"),
    ("Sangvi, Pimpri-Chinchwad, Maharashtra, 411027", 18.5782, 73.8176, "suburb", "old new sangvi"),
    ("Rahatani, Pimpri-Chinchwad, Maharashtra, 411017", 18.6079, 73.7848, "suburb", "rahatani"),
    ("Kalewadi, Pimpri-Chinchwad, Maharashtra, 411017", 18.6152, 73.7812, "suburb", "kalewadi phata"),
    ("Thergaon, Pimpri-Chinchwad, Maharashtra, 411033", 18.6122, 73.7676, "suburb", "thergaon"),
    ("Chinchwad, Pimpri-Chinchwad, Maharashtra, 411019", 18.6279, 73.7868, "suburb", "chinchwad station road"),
    ("Akurdi, Pimpri-Chinchwad, Maharashtra, 411035", 18.6476, 73.7681, "suburb", "akurdi railway station"),
    ("Nigdi Pradhikaran, Pimpri-Chinchwad, Maharashtra, 411044", 18.6517, 73.7684, "suburb", "nigdi bhakti shakti"),
    ("Ravet, Pimpri-Chinchwad, Maharashtra, 412101", 18.6492, 73.7453, "suburb", "ravet mukai chowk"),
    ("Kiwale, Pimpri-Chinchwad, Maharashtra, 412101", 18.6656, 73.7335, "suburb", "kiwale"),
    ("Dehu Road, Pune, Maharashtra, 412101", 18.6815, 73.7351, "suburb", "dehu road"),
    ("Bhosari, Pimpri-Chinchwad, Maharashtra, 411039", 18.6242, 73.8482, "industrial", "bhosari midc"),
    ("Moshi, Pimpri-Chinchwad, Maharashtra, 412105", 18.6789, 73.8508, "suburb", "moshi"),
    ("Chikhali, Pimpri-Chinchwad, Maharashtra, 411062", 18.6798, 73.8117, "suburb", "chikhali"),
    ("Charholi Budruk, Pimpri-Chinchwad, Maharashtra, 412105", 18.6365, 73.9089, "suburb", "charholi alandi"),
    ("Alandi, Pune, Maharashtra, 412105", 18.6774, 73.8981, "landmark", "alandi temple"),
    ("Chakan MIDC, Pune, Maharashtra, 410501", 18.7606, 73.8636, "industrial", "chakan industrial area"),
    ("Talegaon Dabhade, Pune, Maharashtra, 410507", 18.7350, 73.6758, "suburb", "talegaon midc"),

    # --- South Pune (Katraj, Dhankawadi, Bibwewadi, Kondhwa, Undri, Sinhagad Road, Nanded City) ---
    ("Katraj, Pune, Maharashtra, 411046", 18.4575, 73.8677, "suburb", "katraj snake park chowk zoo"),
    ("Dhankawadi, Pune, Maharashtra, 411043", 18.4631, 73.8548, "suburb", "dhankawadi bharti vidyapeeth"),
    ("Bharti Vidyapeeth, Dhankawadi, Pune, Maharashtra, 411043", 18.4572, 73.8508, "college", "bharati vidyapeeth"),
    ("Bibwewadi, Pune, Maharashtra, 411037", 18.4748, 73.8648, "suburb", "bibwewadi upper depot"),
    ("Balaji Nagar, Pune, Maharashtra, 411043", 18.4694, 73.8588, "suburb", "balajinagar"),
    ("Ambegaon Budruk, Pune, Maharashtra, 411046", 18.4488, 73.8415, "suburb", "ambegaon"),
    ("Narhe, Pune, Maharashtra, 411041", 18.4533, 73.8211, "suburb", "narhe sinhagad campus"),
    ("Dhayari, Pune, Maharashtra, 411041", 18.4461, 73.8091, "suburb", "dhayari phata"),
    ("Sinhagad Road, Pune, Maharashtra, 411051", 18.4735, 73.8271, "road", "sinhagad rd manik baug anand nagar vadgaon"),
    ("Vadgaon Budruk, Sinhagad Road, Pune, Maharashtra, 411041", 18.4682, 73.8208, "suburb", "vadgaon bk"),
    ("Nanded City, Sinhagad Road, Pune, Maharashtra, 411041", 18.4563, 73.7885, "suburb", "nanded city"),
    ("Khadakwasla, Pune, Maharashtra, 411024", 18.4408, 73.7654, "landmark", "khadakwasla dam"),
    ("Kondhwa, Pune, Maharashtra, 411048", 18.4695, 73.8890, "suburb", "kondhwa nibm road"),
    ("NIBM Road, Kondhwa, Pune, Maharashtra, 411048", 18.4675, 73.8965, "road", "nibm annexe"),
    ("Gokul Nagar, Katraj Kondhwa Road, Pune, Maharashtra, 411048", 18.4525, 73.8732, "suburb", "gokul nagar"),
    ("Wanowrie, Pune, Maharashtra, 411040", 18.4945, 73.8998, "suburb", "wanowrie jagtap chowk"),
    ("Lulla Nagar, Pune, Maharashtra, 411040", 18.4878, 73.8886, "suburb", "lullanagar"),
    ("Undri, Pune, Maharashtra, 411060", 18.4526, 73.9136, "suburb", "undri"),
    ("Pisoli, Pune, Maharashtra, 411060", 18.4552, 73.9032, "suburb", "pisoli"),
    ("Mohammed Wadi, Pune, Maharashtra, 411060", 18.4777, 73.9163, "suburb", "mohammedwadi"),
    ("Handewadi, Pune, Maharashtra, 411028", 18.4735, 73.9388, "suburb", "handewadi"),
    ("Yewalewadi, Pune, Maharashtra, 411048", 18.4317, 73.8878, "suburb", "yewalewadi"),
    ("Saswad, Pune, Maharashtra, 412301", 18.3424, 74.0312, "suburb", "saswad purandar"),
]


def search_pune_curated(query: str) -> list[dict]:
    """Match curated Pune locations instantaneously (token-aware)."""
    q = (query or "").strip().lower()
    if len(q) < 2:
        return []
    # Split query into meaningful tokens, ignoring generic filler words if other tokens exist
    raw_tokens = [t for t in q.replace(",", " ").replace("(", " ").replace(")", " ").split() if len(t) >= 2]
    if not raw_tokens:
        return []
    generic = {"pune", "maharashtra", "india", "road", "rd", "private", "limited", "pvt", "ltd"}
    specific_tokens = [t for t in raw_tokens if t not in generic]
    match_tokens = specific_tokens or raw_tokens

    scored: list[tuple[float, dict]] = []
    for idx, (label, lat, lng, cat, keywords) in enumerate(PUNE_PLACES):
        hay = f"{label} {keywords}".lower()
        name_part = label.split(",")[0].lower()
        if q in hay:
            score = 165.0 if name_part.startswith(q) else 150.0
        else:
            hits = sum(1 for t in match_tokens if t in hay)
            if hits == 0:
                continue
            ratio = hits / len(match_tokens)
            # Require strong token match so unrelated entries never pollute results
            if len(match_tokens) >= 2 and hits < max(1, len(match_tokens) - 1) and ratio < 0.6:
                continue
            score = 100.0 * ratio
            if any(t in name_part for t in match_tokens):
                score += 20.0
        scored.append((
            score,
            {
                "placeId": f"pune-{idx}",
                "displayName": label,
                "category": cat,
                "latitude": lat,
                "longitude": lng,
                "distanceKm": 0.0,
            },
        ))

    scored.sort(key=lambda x: x[0], reverse=True)
    return [item for _, item in scored[:10]]
