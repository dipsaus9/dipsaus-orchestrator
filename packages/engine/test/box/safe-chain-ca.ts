// A CA certificate as Safe-Chain makes its own (DIPO-625): `CN=safe-chain proxy`, valid for 24
// hours, made with `openssl req -x509 -newkey ec -subj "/CN=safe-chain proxy"` (the key thrown away).
// Tests that read a CA's expiry use it; a test clock near `SAFE_CHAIN_CA_NOT_AFTER` is a CA about
// to lapse.

export const SAFE_CHAIN_CA_NOT_BEFORE = Date.UTC(2026, 11, 11, 12, 0, 0);
export const SAFE_CHAIN_CA_NOT_AFTER = Date.UTC(2026, 11, 12, 12, 0, 0);

export const SAFE_CHAIN_CA_PEM = `\
-----BEGIN CERTIFICATE-----
MIIBizCCATGgAwIBAgIUT8T3iTLTKzD7IwVcrhPuyxrO97kwCgYIKoZIzj0EAwIw
GzEZMBcGA1UEAwwQc2FmZS1jaGFpbiBwcm94eTAeFw0yNjEyMTExMjAwMDBaFw0y
NjEyMTIxMjAwMDBaMBsxGTAXBgNVBAMMEHNhZmUtY2hhaW4gcHJveHkwWTATBgcq
hkjOPQIBBggqhkjOPQMBBwNCAATpJxcVWEAMOikw+vtRJZ2ont/8V5emjYPMMNIR
gi10jd7Hv8RYuOnxx5vdeQUwISiyb9rBZIy5G1oPxHKHjemuo1MwUTAdBgNVHQ4E
FgQUqTQbe70K15+RXYCnsi4xk+lVDY0wHwYDVR0jBBgwFoAUqTQbe70K15+RXYCn
si4xk+lVDY0wDwYDVR0TAQH/BAUwAwEB/zAKBggqhkjOPQQDAgNIADBFAiEAspi2
ymJccMO7eCHwttiZAOhMmmdA9bXmEEeydinjXoICIGELj/4umqoX1vr7aeT0uPf6
9BVW8pzZl8irwusfJhaP
-----END CERTIFICATE-----
`;

/** Another CA of the same name and dates: what a Safe-Chain that made a new CA would hold. */
export const OTHER_SAFE_CHAIN_CA_PEM = `\
-----BEGIN CERTIFICATE-----
MIIBizCCATGgAwIBAgIUIdxstdyPTVV/dAlRCLACgLfXNZMwCgYIKoZIzj0EAwIw
GzEZMBcGA1UEAwwQc2FmZS1jaGFpbiBwcm94eTAeFw0yNjEyMTExMjAwMDBaFw0y
NjEyMTIxMjAwMDBaMBsxGTAXBgNVBAMMEHNhZmUtY2hhaW4gcHJveHkwWTATBgcq
hkjOPQIBBggqhkjOPQMBBwNCAATjVux2rPZJm/crcijgEOg2s8hz0n3KZun9E1gC
AhGulgoA+Lhuq/DuL+FGR+3KXfdPCskBNkYBnaZSRQMrgLv8o1MwUTAdBgNVHQ4E
FgQU9hjQuCq1TBBb5QQik0m95sM3Qn4wHwYDVR0jBBgwFoAU9hjQuCq1TBBb5QQi
k0m95sM3Qn4wDwYDVR0TAQH/BAUwAwEB/zAKBggqhkjOPQQDAgNIADBFAiEAvvhG
H8zWt7jd1ryUmuagYCXe5mldTG5/s+L49OhqEKgCIDIn0Nh0RR+oLrdmZUGY8lpK
JUKAjauFnS2jMaewk26G
-----END CERTIFICATE-----
`;

/** A root certificate that is not Safe-Chain's (as the bundle's other roots). */
export const OTHER_ROOT_PEM = `\
-----BEGIN CERTIFICATE-----
MIIBfTCCASOgAwIBAgIUBofcFhCfqy+VldKsBVMkl293TIYwCgYIKoZIzj0EAwIw
FDESMBAGA1UEAwwJU29tZSBSb290MB4XDTI2MTIxMTE1NTkzOVoXDTM2MTIwODE1
NTkzOVowFDESMBAGA1UEAwwJU29tZSBSb290MFkwEwYHKoZIzj0CAQYIKoZIzj0D
AQcDQgAExLl50CFC4qB9iN9qmUEx/ZHxCaEM48XAqu/TeCDPQEkXuHjRUL3Xwcju
Cf8rCwNywg3avkW714Am3o2qFkxmDaNTMFEwHQYDVR0OBBYEFAVcsm1BcOdzCsON
wD73qww+qEC/MB8GA1UdIwQYMBaAFAVcsm1BcOdzCsONwD73qww+qEC/MA8GA1Ud
EwEB/wQFMAMBAf8wCgYIKoZIzj0EAwIDSAAwRQIhAKMEar/0oZN8s69LdMkL2aSq
lmT+xkyw3cmVF2q0eQrjAiA6uHH1LEd3O3xZv858rYtmV/xLm336ILra3w9WSuox
vA==
-----END CERTIFICATE-----
`;
