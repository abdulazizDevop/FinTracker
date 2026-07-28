# Deploy — «Имран Окна»

Timeweb Cloud 50 (2 vCPU / 4 GB RAM / 50 GB NVMe) uchun yozilgan.
Ubuntu 24.04 LTS + Docker Compose: Caddy → backend → PostgreSQL.

Backend **ixtiyoriy**. Usiz ham ilova to'liq ishlaydi — u faqat uch narsani
qo'shadi: telefon qulflanganda keladigan push, bulutdagi zaxira va parolning
server tomonda tekshirilishi.

---

## 1. Serverni tayyorlash

```bash
# Timeweb panelida server yaratilgach, root sifatida:
apt update && apt upgrade -y
apt install -y ca-certificates curl git ufw

# Docker
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] \
  https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo $VERSION_CODENAME) stable" \
  > /etc/apt/sources.list.d/docker.list
apt update && apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# Faqat kerakli portlar
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
```

> **Muhim:** Caddy HTTPS sertifikatini olishi uchun domenning A-yozuvi server
> IP siga qaratilgan bo'lishi va 80/443 portlari ochiq bo'lishi shart.

## 2. Node va swap

Frontend serverda yig'iladi, shuning uchun Node kerak. Swap — build
xotirasi yetmay qolsa himoya (4 GB da ham zarar qilmaydi).

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs
node -v    # v22.x

# 2 GB swap
fallocate -l 2G /swapfile && chmod 600 /swapfile
mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
free -h
```

## 3. Kodni joylash

```bash
mkdir -p /opt/imran && cd /opt/imran
git clone https://github.com/abdulazizDevop/FinTracker.git .
```

> SSH kalit sozlangan bo'lsa: `git clone git@github.com:abdulazizDevop/FinTracker.git .`

## 4. Sirlarni yaratish

Kalitlar serverda tug'iladi va u yerdan chiqmaydi:

```bash
cd /opt/imran/deploy

VAPID=$(docker run --rm node:22-alpine sh -c \
  "npm i -s web-push >/dev/null 2>&1 && node -e \"
    const k=require('web-push').generateVAPIDKeys();
    console.log('VAPID_PUBLIC_KEY='+k.publicKey);
    console.log('VAPID_PRIVATE_KEY='+k.privateKey);\"")

cat > .env <<EOF
DOMAIN=ВАШ_ДОМЕН
POSTGRES_USER=imran
POSTGRES_DB=imran
POSTGRES_PASSWORD=$(openssl rand -base64 32 | tr -d '/+=')
JWT_SECRET=$(openssl rand -base64 48)
JWT_HOURS=12
$VAPID
VAPID_SUBJECT=mailto:admin@ВАШ_ДОМЕН
DEFAULT_PASSWORD=8088
BACKUP_KEEP=30
EOF

chmod 600 .env
```

`DOMAIN` va `VAPID_SUBJECT` dagi `ВАШ_ДОМЕН` ni almashtiring.

## 5. Frontend'ni yig'ish

Frontend backend manzilini **build paytida** biladi, shuning uchun
`VITE_API_URL` build oldidan beriladi va u `.env` dagi `DOMAIN` bilan
aynan mos kelishi kerak (aks holda CORS bloklaydi):

```bash
cd /opt/imran
npm ci
VITE_API_URL=https://ВАШ_ДОМЕН npm run build
rm -rf deploy/www && cp -r dist deploy/www
```

## 6. Ishga tushirish

```bash
cd /opt/imran/deploy
docker compose up -d --build
docker compose ps
docker compose logs -f caddy      # sertifikat olinishini kuzatish, Ctrl+C bilan chiqish
```

Tekshirish:

```bash
curl -s https://ВАШ_ДОМЕН/api/health | jq
# {"ok":true,"pushEnabled":true,"mustChangePassword":true,...}
```

## 7. Birinchi kirish

1. Telefonda `https://ВАШ_ДОМЕН` ni oching
2. Parol: `8088`
3. **Darhol «Ещё → Пароль» da parolni o'zgartiring** — sozlamalarda
   ogohlantirish turadi
4. iPhone'da: «Поделиться» → «На экран „Домой“», keyin ilovani ikonkadan
   oching — **push shusiz ishlamaydi**
5. «Ещё → Push при закрытом приложении» ni yoqing va
   «Отправить проверочное уведомление» bilan tekshiring

## 8. Kunlik zaxira

```bash
crontab -e
```

```
0 3 * * * /opt/imran/deploy/backup.sh >> /var/log/imran-backup.log 2>&1
```

Nusxalar `deploy/backups/` da, 30 kundan eskilari avtomatik o'chadi.
Serverdan tashqariga ham chiqarish tavsiya etiladi (Timeweb S3, ~2 ₽/GB).

## 9. Yangilash

```bash
cd /opt/imran
git pull
npm ci
VITE_API_URL=https://ВАШ_ДОМЕН npm run build
rm -rf deploy/www && cp -r dist deploy/www
cd deploy && docker compose up -d --build backend
```

Service Worker `autoUpdate` rejimida — foydalanuvchi ilovani keyingi
ochganda yangi versiya o'zi tortiladi.

---

## Resurs taqsimoti (4 GB)

| Komponent | Chegara |
|---|---|
| PostgreSQL | 1 GB |
| Backend | 512 MB |
| Caddy | 256 MB |
| OS + Docker | ~500 MB |
| Zapas | ~1.7 GB |

Chegaralar `docker-compose.yml` da qo'yilgan — bitta konteyner butun
serverni yeb qo'ymaydi.

## Nosozliklar

| Belgi | Sabab | Yechim |
|---|---|---|
| `curl /api/health` javob bermaydi | backend ko'tarilmagan | `docker compose logs backend` |
| HTTPS olinmadi | DNS yoki 80-port | `dig ВАШ_ДОМЕН`, `ufw status` |
| Push kelmaydi (iPhone) | PWA o'rnatilmagan | «На экран „Домой“» qiling |
| Push kelmaydi (hammada) | VAPID yo'q | `.env` da kalitlar bormi, `/api/health` da `pushEnabled` |
| «Сервер недоступен» | CORS | `.env` dagi `DOMAIN` build paytidagi `VITE_API_URL` bilan mos kelsinmi |
| Build OOM | 2 GB RAM | swap qo'shing yoki lokal build qiling |

## Xavfsizlik eslatmasi

Bu qatlam — bir kishilik biznes uchun mo'ljallangan mutanosib himoya:
HTTPS, bcrypt, JWT, urinishlarni cheklash, CSP, root'siz konteyner, baza
tashqariga chiqarilmagan. Bank darajasidagi tizim emas — ko'p foydalanuvchi
yoki tashqi kirish kerak bo'lsa auth qayta ko'rib chiqilishi kerak.
