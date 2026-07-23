import math
import re

SEVERITY_RULES = [
    {
        "weight": 1.0,
        "keywords": [
            "must", "require", "mandatory", "essential", "crucial", "critical",
            "vital", "key", "core", "minimum", "missing", "no experience",
            "does not have", "lacks"
        ]
    },
    {
        "weight": 0.6,
        "keywords": [
            "should", "preferred", "advantage", "plus", "beneficial", "good to have",
            "ideal", "limited", "basic", "some", "needs", "requires improvement"
        ]
    }
]

DEFAULT_WEIGHT = 0.3
NON_ACTIONABLE_KEYWORDS = ["no gaps identified", "none", "n/a", "not applicable"]

GAP_COEF = 4.5
GAP_EXP = 0.85
KW_COEF = 2.0
KW_MULT = 1.6
IMP_COEF = 1.5
IMP_MULT = 1.2

MAX_SCORE = 95.0
MIN_SCORE = 50.0

UP_STEP = 12.0
DOWN_STEP = 2.0
BLEND = 0.7

def _analyze_gaps(gaps):
    actionable = []
    for gap in gaps:
        lower_gap = gap.lower()
        if any(kw in lower_gap for kw in NON_ACTIONABLE_KEYWORDS):
            continue
            
        weight = DEFAULT_WEIGHT
        for rule in SEVERITY_RULES:
            if any(kw in lower_gap for kw in rule["keywords"]):
                weight = rule["weight"]
                break
                
        actionable.append({
            "text": gap,
            "weight": weight
        })
    return actionable

def calculate_score_adjustment(base_score: float, gaps: list, missing_keywords: list, improvements: list) -> dict:
    actionable_gaps = _analyze_gaps(gaps)
    
    gap_weight_sum = sum(g["weight"] for g in actionable_gaps)
    gap_penalty = GAP_COEF * (gap_weight_sum ** GAP_EXP) if gap_weight_sum > 0 else 0
    
    kw_count = len(missing_keywords)
    kw_penalty = KW_COEF * math.log(1 + (KW_MULT * kw_count))
    
    imp_count = len(improvements)
    imp_penalty = IMP_COEF * math.log(1 + (IMP_MULT * imp_count))
    
    total_penalty = gap_penalty + kw_penalty + imp_penalty
    
    target_score = MAX_SCORE - total_penalty
    target_score = max(MIN_SCORE, min(MAX_SCORE, target_score))
    
    # Bound adjustments
    if target_score > base_score:
        diff = target_score - base_score
        adjustment = min(diff, UP_STEP)
        final_score = base_score + adjustment
    else:
        # Downward pressure blends scores but is capped
        blended = (target_score * BLEND) + (base_score * (1 - BLEND))
        diff = base_score - blended
        adjustment = -min(diff, DOWN_STEP)
        final_score = base_score + adjustment
        
    final_score = max(0.0, min(100.0, final_score))
    
    return {
        "finalScore": round(final_score),
        "targetScore": round(target_score),
        "adjustment": round(adjustment, 2),
        "penalties": {
            "gaps": -round(gap_penalty, 2),
            "keywords": -round(kw_penalty, 2),
            "improvements": -round(imp_penalty, 2),
            "total": -round(total_penalty, 2)
        },
        "counts": {
            "actionableGapCount": len(actionable_gaps),
            "actionableGapWeight": round(gap_weight_sum, 2),
            "missingKeywordCount": kw_count,
            "improvementCount": imp_count
        },
        "actionable": actionable_gaps
    }
