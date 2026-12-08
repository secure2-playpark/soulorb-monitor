SoulOrbWatcher GitHub Pages v1.3.3.44 — Read Hotfix 1

อัปโหลด app.js และ index.html ทับไฟล์เดิมที่ root ของ branch main เท่านั้น
ไม่ต้องแก้ config.js, style.css, data branch, Token หรือโปรแกรม EXE
เมื่อ Pages deploy สำเร็จ ให้เปิดเว็บใหม่ (Ctrl+F5)

Public mode: ค้นหารายชื่อไฟล์ผ่าน REST API 1 ครั้งต่อชั่วโมงต่อ browser cache ตามปกติ
โหลด JSON จาก raw.githubusercontent.com/OWNER/REPO/monitor-data/data/ ทุก 5 นาที
หากโดน rate limit จะใช้รายชื่อเดิมหากมี; ครั้งแรกที่ยังไม่มี cache ต้องรอ reset
ไฟล์ raw อาจมี CDN cache จึงไม่รับประกันความสดระดับวินาที
เครื่องใหม่อาจใช้เวลาถึงหนึ่งชั่วโมงกว่าจะถูกค้นพบ

ทางเลือก: หากต้องการไม่ใช้ REST API ฝั่งเว็บเลย ให้เพิ่ม snapshotFiles ใน config.js
ตัวอย่าง snapshotFiles: ["<32-hex-device-id>.json", "<32-hex-device-id>.json"]
ใช้ชื่อไฟล์จริงจาก monitor-data/data และแก้รายชื่อเองเมื่อเพิ่มเครื่อง
ไม่ต้องใส่ Token ใน config.js
Private mode ยังใช้วิธีเดิม ไม่ได้รับการปรับลด API ในรอบนี้

Validation: Node syntax + mock tests, ไม่ได้ deploy หรือทดสอบกับบัญชี GitHub จริง
