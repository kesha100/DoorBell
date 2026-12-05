"""Deterministic allergen / diet check on Hungarian product names.

The model is told about allergies too, but the basket check must not depend on the model getting it right."""
import re

from .schemas import Profile

# allergy keyword (English, as the chat produces it) -> regex over the Hungarian product name
ALLERGEN_PATTERNS: dict[str, str] = {
    "nuts": r"dió|mogyoró|mandula|pisztácia|kesu|földimogyoró|\bnut",
    "peanuts": r"földimogyoró|mogyoróvaj",
    "lactose": r"\btej\b|tejföl|tejszín|sajt|túró|joghurt|kefir|\bvaj\b|mozzarella|trappista|parmez|mascarpone|ricotta",
    "milk": r"\btej\b|tejföl|tejszín|sajt|túró|joghurt|kefir|\bvaj\b|mozzarella|trappista|parmez|mascarpone|ricotta",
    "gluten": r"liszt|kenyér|kifli|zsemle|tészta|spagetti|penne|fusilli|farfalle|toast|bagett|búza|rozs|árpa|zab|kuszkusz|bulgur|croissant|kalács",
    "eggs": r"tojás",
    "egg": r"tojás",
    "fish": r"\bhal\b|halfilé|lazac|tonhal|tőkehal|pisztráng|makréla|hekk|szardínia|pangasius",
    "shellfish": r"garnéla|rák|kagyló|tintahal",
    "soy": r"\bszója|tofu",
    "sesame": r"szezám",
}
MEAT_CATEGORY = "Hús, hal"
MEAT_PATTERN = r"csirke|sertés|marha|pulyka|kacsa|bárány|sonka|szalámi|kolbász|virsli|bacon|szalonna|darált|\bhal\b|lazac|tonhal"


def _pattern(allergy: str) -> str | None:
    a = allergy.strip().lower()
    if a in ALLERGEN_PATTERNS:
        return ALLERGEN_PATTERNS[a]
    for key, pat in ALLERGEN_PATTERNS.items():   # "tree nuts", "lactose intolerant", ...
        if key in a:
            return pat
    return None


def problems(product: dict, profile: Profile) -> list[str]:
    """Why this product conflicts with the profile (empty list = fine)."""
    name = product["name"].lower()
    out = []
    for allergy in profile.allergies or []:
        pat = _pattern(allergy)
        if pat and re.search(pat, name):
            out.append(allergy)
    diet = (profile.diet or "").lower()
    if diet in ("vegetarian", "vegan") and (product.get("category") == MEAT_CATEGORY or re.search(MEAT_PATTERN, name)):
        out.append(diet)
    if diet == "vegan" and re.search(ALLERGEN_PATTERNS["milk"] + "|" + ALLERGEN_PATTERNS["eggs"] + "|méz", name):
        out.append("vegan")
    return out
