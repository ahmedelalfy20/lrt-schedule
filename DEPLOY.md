# الرفع على سيرفر (Sub-domain)

المثال بيفترض إن الساب دومين `lrt.example.com` — غيّره باسمك.

## 1) DNS
اعمل **A record** للساب دومين (مثلاً `lrt`) يشاور على IP السيرفر.

## 2) شغّل الموقع — اختار طريقة

### أ) Docker (الأسهل)
```bash
git clone https://github.com/ahmedelalfy20/lrt-schedule /opt/lrt-schedule
cd /opt/lrt-schedule
docker compose up -d --build
curl http://127.0.0.1:3100/healthz   # {"ok":true}
```
الداتا بتتحفظ في `/opt/lrt-schedule/data/lrt.db`.

### ب) Node + systemd (من غير Docker)
محتاج Node 22.5+.
```bash
git clone https://github.com/ahmedelalfy20/lrt-schedule /opt/lrt-schedule
cd /opt/lrt-schedule && npm ci --omit=dev
cp .env.example .env
useradd --system --no-create-home lrt && chown -R lrt /opt/lrt-schedule
cp deploy/lrt.service /etc/systemd/system/ && systemctl daemon-reload && systemctl enable --now lrt
```

## 3) nginx + HTTPS
```bash
cp deploy/nginx-subdomain.conf /etc/nginx/sites-available/lrt   # وعدّل server_name
ln -s /etc/nginx/sites-available/lrt /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
certbot --nginx -d lrt.example.com
```
لازم HTTPS: في الـ production الكوكي `Secure` ومش هتشتغل على http.

## 4) أول خطوة بعد الرفع
افتح الموقع واعمل **حسابك أنت الأول** — أول حساب هو السوبر أدمن.

## التحديث
```bash
cd /opt/lrt-schedule && git pull
docker compose up -d --build        # أو: npm ci --omit=dev && systemctl restart lrt
```
التحديثات على الداتابيز (محطات/مواعيد جديدة) بتتطبق لوحدها أول ما السيرفر يقوم، ومن غير ما تمسح الداتا.

## باك أب
```bash
sqlite3 /opt/lrt-schedule/data/lrt.db ".backup '/root/lrt-$(date +%F).db'"
```
