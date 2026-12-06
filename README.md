# Sharea — Partage direct sans perte & Convertisseur local

[![Accéder à Sharea](https://img.shields.io/badge/Application_en_ligne-sharea.pages.dev-10B981?style=for-the-badge&logo=cloudflare&logoColor=white)](https://sharea.pages.dev)
[![PWA Ready](https://img.shields.io/badge/PWA-Installable-0F172A?style=for-the-badge&logo=pwa&logoColor=10B981)](https://sharea.pages.dev)
[![Compression](https://img.shields.io/badge/Compression-0%25_Qualit%C3%A9_Originale-059669?style=for-the-badge)](https://sharea.pages.dev)

**Sharea** est une application web progressive (PWA) gratuite et sans inscription dédiée au transfert de fichiers en qualité 100 % originale et à la conversion multimédia sans perte directement dans le navigateur.

🌐 **Lien direct de l'application :** [https://sharea.pages.dev](https://sharea.pages.dev)

---

## Pourquoi Sharea ?

Les messageries classiques compressent automatiquement les photos, vidéos et fichiers audio, dégradant leur netteté et leur résolution. **Sharea** garantit un flux binaire intact (`0 % compression`) d'un appareil à l'autre, tout en protégeant la vie privée des utilisateurs grâce au chiffrement de bout en bout et au traitement local.

---

## Fonctionnalités principales

### 1. Direct P2P (jusqu'à 5 Go)
* Transfert instantané d'appareil à appareil (PC, Mac, Android, iPhone) sans passer par un serveur de stockage.
* Connexion rapide via un **code à 6 caractères** ou par **scan de QR Code**.
* Prise en charge des formats bruts et lourds (`HEIC`, `RAW`, `MOV`, `MP4`, archives, documents) à pleine vitesse.

### 2. Lien Cloud 24h (jusqu'à 2 Go)
* Partage à distance via un lien sécurisé valable **24 heures**.
* **Chiffrement AES-256** effectué directement dans le navigateur avant l'envoi.
* **Auto-destruction après ouverture** : suppression définitive du fichier dès son téléchargement par le destinataire.
* **Suppression des métadonnées GPS / EXIF** pour protéger la localisation et les informations de prise de vue des photos.

### 3. Convertisseur 100 % sans perte (Traitement local)
Toutes les conversions s'exécutent localement sur l'appareil de l'utilisateur sans aucun envoi vers un serveur externe :
* **Images :** Conversion de `JPG`, `WebP`, `BMP`, `SVG` ou `GIF` vers **PNG (100 % sans perte)**, **WebP (Qualité 1.0)** ou **BMP brut 32-bit** en conservant la résolution exacte au pixel près.
* **Audio :** Conversion de `MP3`, `M4A`, `AAC`, `OGG` ou `FLAC` vers **WAV PCM 16-bit** non compressé.
* **Archive ZIP :** Regroupement de plusieurs fichiers dans une archive `.zip` à **0 % de compression** pour préserver l'intégrité bit-à-bit.
* **Envoi direct :** Possibilité de transférer immédiatement le fichier converti via Sharea en un clic.

### 4. PWA & Intégration système
* **Installable sans store :** Ajout direct sur l'écran d'accueil (Android, iOS, Windows, macOS) avec détection automatique de l'appareil.
* **Menu de partage natif (Web Share Target) :** Apparaît directement dans la feuille de partage Android pour envoyer des fichiers depuis la galerie ou le gestionnaire de fichiers.
* **Confidentialité totale :** Historique local des transferts stocké uniquement dans le navigateur (avec graphique d'activité) et bascule instantanée entre **mode sombre** et **mode clair**.

---

## Architecture technique

* **Frontend :** React, TypeScript, Vite, Tailwind CSS
* **PWA & Stockage local :** Service Worker (`sw.js`), Web App Manifest (`share_target`), IndexedDB
* **Traitement multimédia côté client :** Web Audio API, HTML5 Canvas API, Web Crypto API (AES-256)
* **Hébergement & Infrastructure :** Cloudflare Pages, Cloudflare Workers, Cloudflare R2 Object Storage

---

## Utilisation rapide

1. Ouvrez **[https://sharea.pages.dev](https://sharea.pages.dev)** sur votre navigateur (ou installez l'application via le bouton **Installer**).
2. Choisissez **Direct P2P** pour un envoi en face à face, **Lien Cloud 24h** pour un partage à distance sécurisé, ou **Convertir** pour transformer un fichier sans perte.
3. Partagez le **code à 6 caractères**, le **QR Code** ou le **lien chiffré** avec votre destinataire.

---

## Auteur & Contact

Développé par **Raphael Business Pro** ([@nathadams-analyste](https://github.com/nathadams-analyste))  
Contact : [raphaelbusinesspro@outlook.com](mailto:raphaelbusinesspro@outlook.com)
