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

**Docker Hub limitini darhol chetlab o'ting.** Docker Hub anonim pull'ni
soatiga 10 taga cheklaydi va bu **IP bo'yicha** hisoblanadi — datacenter IP si
boshqa mijozlar bilan bo'lishilgani uchun kvota deyarli har doim tugagan
bo'ladi (`429 Too Many Requests`). Google keshi buni hal qiladi:

```bash
cat > /etc/docker/daemon.json <<'EOF'
{
  "registry-mirrors": ["https://mirror.gcr.io"]
}
EOF
systemctl restart docker && sleep 3
docker info 2>/dev/null | grep -A2 "Registry Mirrors"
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

Kalitlar serverda tug'iladi va u yerdan chiqmaydi. VAPID (push) kalitlari
keyinroq, 7-bosqichda qo'shiladi — ular backend image ichida yasaladi,
shunda internetga ham, `npm install` ga ham bog'liq bo'lmaydi.

```bash
cd /opt/imran/deploy

cat > .env <<EOF
DOMAIN=ВАШ_ДОМЕН
POSTGRES_USER=imran
POSTGRES_DB=imran
POSTGRES_PASSWORD=$(openssl rand -base64 32 | tr -d '/+=')
JWT_SECRET=$(openssl rand -base64 48)
JWT_HOURS=12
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
# {"ok":true,"pushEnabled":false,"mustChangePassword":true,...}
```

Shu bosqichda `pushEnabled` hali `false` — bu normal.

## 7. Push'ni yoqish

Kalitlar backend image ichida yasaladi (`web-push` u yerda allaqachon bor):

```bash
cd /opt/imran/deploy

docker compose run --rm --no-deps backend \
  node -e 'const k=require("web-push").generateVAPIDKeys();
           console.log("VAPID_PUBLIC_KEY="+k.publicKey);
           console.log("VAPID_PRIVATE_KEY="+k.privateKey)' \
  | tr -d "\r" > /tmp/vapid.txt

# Ikkita to'liq qator borligini ko'ring, keyin .env ga qo'shing
sed -i '/^VAPID_PUBLIC_KEY=/d; /^VAPID_PRIVATE_KEY=/d' .env
cat /tmp/vapid.txt >> .env
shred -u /tmp/vapid.txt 2>/dev/null || rm -f /tmp/vapid.txt

docker compose up -d backend
sleep 6
curl -s https://ВАШ_ДОМЕН/api/health
# "pushEnabled":true bo'lishi kerak
```

> **Maxfiy kalitni hech qayerga nusxalamang.** U faqat `.env` da qolsin.
> Almashtirilsa barcha mavjud push obunalari kuchini yo'qotadi — foydalanuvchilar
> qayta yoqishlari kerak bo'ladi.

Frontend'ni qayta yig'ish shart emas: u ochiq kalitni `/api/health` dan
ish paytida oladi.

## 8. Birinchi kirish

1. Telefonda `https://ВАШ_ДОМЕН` ni oching
2. Parol: `8088`
3. **Darhol «Ещё → Пароль» da parolni o'zgartiring** — sozlamalarda
   ogohlantirish turadi
4. iPhone'da: «Поделиться» → «На экран „Домой“», keyin ilovani ikonkadan
   oching — **push shusiz ishlamaydi**
5. «Ещё → Push при закрытом приложении» ni yoqing va
   «Отправить проверочное уведомление» bilan tekshiring

## 9. Kunlik zaxira

```bash
crontab -e
```

```
0 3 * * * /opt/imran/deploy/backup.sh >> /var/log/imran-backup.log 2>&1
```

Nusxalar `deploy/backups/` da, 30 kundan eskilari avtomatik o'chadi.
Serverdan tashqariga ham chiqarish tavsiya etiladi (Timeweb S3, ~2 ₽/GB).

## 10. Yangilash

```bash
cd /opt/imran && ./deploy/update.sh
```

Skript kodni tortadi, frontend'ni to'g'ri domen bilan yig'adi, e'lon qiladi
va natijani tekshiradi.

> ⚠️ **`rm -rf deploy/www` qilmang.** Bu papka Caddy konteyneriga
> bind-mount qilingan. O'chirsangiz konteyner ichidagi mount o'chirilgan
> papkaga ishora qilib qoladi va fayllarni qayta nusxalasangiz ham
> **hamma narsa 404 qaytaradi** — `/api/health` ishlaydi, sayt esa yo'q.
> Agar shunday bo'lib qolgan bo'lsa: `docker compose restart caddy`.
>
> `update.sh` papkani o'chirmaydi, faqat ichini almashtiradi.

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
| `429 Too Many Requests` image tortishda | Docker Hub IP limiti | `daemon.json` da `mirror.gcr.io` (1-bosqich) |
| `pushEnabled: false` | VAPID `.env` da yo'q | 7-bosqichni takrorlang, `grep VAPID .env` |
| Sayt 404, lekin `/api/health` 200 | `deploy/www` o'chirilgan → bind-mount buzilgan | `docker compose restart caddy` |
| Logotip/PWA ishlamaydi | `manifest.webmanifest` yoki icon'lar 404 | yuqoridagi bilan bir xil sabab |

## Xavfsizlik eslatmasi

Bu qatlam — bir kishilik biznes uchun mo'ljallangan mutanosib himoya:
HTTPS, bcrypt, JWT, urinishlarni cheklash, CSP, root'siz konteyner, baza
tashqariga chiqarilmagan. Bank darajasidagi tizim emas — ko'p foydalanuvchi
yoki tashqi kirish kerak bo'lsa auth qayta ko'rib chiqilishi kerak.
