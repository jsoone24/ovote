"""Create a short-lived relay only for the disposable local cryptogen network."""
import datetime as dt
import os
from pathlib import Path
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization as ser
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID

os.umask(0o077)
root = Path(__file__).resolve().parents[1] / 'crypto-config'
ca = root / 'peerOrganizations/org1.ovote.local/ca'
issuer = x509.load_pem_x509_certificate((ca / 'ca.org1.ovote.local-cert.pem').read_bytes())
signer = ser.load_pem_private_key((ca / 'priv_sk').read_bytes(), None)
key = ec.generate_private_key(ec.SECP256R1())
now = dt.datetime.now(dt.timezone.utc)
role = x509.UnrecognizedExtension(x509.ObjectIdentifier('1.2.3.4.5.6.7.8.1'),
    b'{"attrs":{"ovote.role":"admin,registrar,trustee"}}')
# Fabric validates the chain at leaf NotBefore + 1s. Keep the leaf inside
# the cryptogen CA window even when its start was rounded to the minute.
cert = (x509.CertificateBuilder()
    .subject_name(x509.Name([x509.NameAttribute(NameOID.ORGANIZATIONAL_UNIT_NAME, 'client'),
                             x509.NameAttribute(NameOID.COMMON_NAME, 'ovote-rehearsal')]))
    .issuer_name(issuer.subject).public_key(key.public_key())
    .serial_number(x509.random_serial_number())
    .not_valid_before(now - dt.timedelta(minutes=1)).not_valid_after(now + dt.timedelta(days=2))
    .add_extension(x509.BasicConstraints(False, None), True)
    .add_extension(x509.KeyUsage(True, False, False, False, False, False, False, False, False), True)
    .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), False)
    .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(issuer.public_key()), False)
    .add_extension(role, False).sign(signer, hashes.SHA256()))
relay = root / 'relay'
(relay / 'keystore').mkdir(parents=True)
(relay / 'keystore/key.pem').write_bytes(key.private_bytes(ser.Encoding.PEM,
    ser.PrivateFormat.PKCS8, ser.NoEncryption()))
(relay / 'cert.pem').write_bytes(cert.public_bytes(ser.Encoding.PEM))
