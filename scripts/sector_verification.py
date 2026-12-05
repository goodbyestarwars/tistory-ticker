"""Evidence/provenance assessment, separate from the business classifier.

Fetching an overview is not a revenue audit or a semantic approval. Keep those
states separate so the UI and offline research cannot mistake them for R1.
"""
import hashlib
import re


def normalize(text):
    return re.sub(r'\s+', '', text or '').rstrip('…')


def assess(row, observation=None):
    observation = observation or {}
    method = row['classificationSource']
    code = {'동일 기준 사업매출 비교': 'R1', '명시된 주력 사업': 'B1',
            '검토된 제품·공정 역할': 'B1', '표준 업종 매핑': 'S1'}.get(method, 'P1')
    if row['industry'] == '기타':
        code = 'U1'
    detail = row.get('detailEvidence') or {}
    statement = detail.get('statement') or row.get('classificationEvidence') or ''
    paragraphs = observation.get('paragraphs') or []
    matched = bool(statement and any(normalize(statement) in normalize(p) for p in paragraphs))
    matched = matched or bool(observation.get('evidenceTextMatched') and observation.get('evidenceDigest') == hashlib.sha256(statement.encode('utf-8')).hexdigest())
    reasons = []
    status = observation.get('status', 'not_checked')
    if status != 'retrieved' or not observation.get('identityMatched'):
        reasons.append('기업개요 원문 미확인')
    if code == 'U1':
        reasons.append('표준 업종 미수록')
    if code == 'B1' and not observation.get('businessReviewed') and not matched:
        reasons.append('주력 사업 원문 대조 필요')
    if row['industry'] in {'AI', '원자력', '방산', '로봇', '신재생에너지'}:
        reasons.append('산업·테마 경계 검토')
    if '미검증' in statement:
        reasons.append('근거에 미검증 항목 존재')
    return dict(
        decisionMethod=code, revenueComparison=code in {'R1', 'R2'},
        confidence=None, sourceStatus=status,
        sourceCheckedAt=observation.get('retrievedAt'),
        sourceDigest=observation.get('sha256'), evidenceTextMatched=matched,
        listingStatus=observation.get('fallbackStatus'),
        businessReviewed=bool(observation.get('businessReviewed')),
        sourcePeriod=None, publishedAt=None, reviewRequired=bool(reasons),
        reviewReasons=reasons,
    )


def taxonomy_digest(sectors):
    return hashlib.sha256('\n'.join(sectors).encode('utf-8')).hexdigest()
