require('dotenv').config();
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const QRCode = require('qrcode');
const path = require('path');

const app = express();
const db = new Database('sp-travel.sqlite');
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS drivers (
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT NOT NULL,
 vehicle_no TEXT NOT NULL, vehicle_type TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS bookings (
 id INTEGER PRIMARY KEY AUTOINCREMENT, customer_name TEXT NOT NULL, phone TEXT NOT NULL,
 pickup TEXT NOT NULL, dropoff TEXT NOT NULL, trip_type TEXT NOT NULL,
 vehicle_type TEXT NOT NULL, travel_date TEXT NOT NULL, fare REAL NOT NULL,
 commission REAL NOT NULL, driver_amount REAL NOT NULL, payment_status TEXT NOT NULL DEFAULT 'pending',
 booking_status TEXT NOT NULL DEFAULT 'awaiting_payment', driver_id INTEGER,
 driver_collection TEXT NOT NULL DEFAULT 'not_collected', created_at TEXT DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(driver_id) REFERENCES drivers(id)
);
`);
const adminPhone = process.env.ADMIN_PHONE || '8884856340';
const adminHash = bcrypt.hashSync(process.env.ADMIN_PASSWORD || 'CHANGE_ME_NOW', 12);
const upiId = process.env.UPI_ID || 'naduvinakeriswagat-4@okicici';

app.use(express.json({limit:'100kb'}));
app.use(session({
 secret: process.env.SESSION_SECRET || 'CHANGE_THIS_SECRET_BEFORE_DEPLOY',
 resave:false, saveUninitialized:false,
 cookie:{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production',maxAge:8*60*60*1000}
}));
app.use(express.static(path.join(__dirname,'public')));

const requireAdmin=(req,res,next)=>req.session.admin?next():res.status(401).json({error:'Admin login required'});
const clean=s=>String(s||'').trim();
const money=n=>Math.round(Number(n)*100)/100;

app.get('/api/config',(req,res)=>res.json({businessName:process.env.BUSINESS_NAME||'SP Travel',upiId,commissionRate:0.10}));
app.post('/api/bookings',(req,res)=>{
 const b=req.body;
 const required=['customerName','phone','pickup','dropoff','tripType','vehicleType','travelDate','fare'];
 if(required.some(k=>!clean(b[k]))) return res.status(400).json({error:'Please complete all booking details.'});
 if(!/^[6-9]\d{9}$/.test(clean(b.phone))) return res.status(400).json({error:'Enter a valid 10-digit Indian mobile number.'});
 const fare=Number(b.fare);
 if(!Number.isFinite(fare)||fare<=0||fare>1000000) return res.status(400).json({error:'Enter a valid trip fare.'});
 const commission=money(fare*0.10), driverAmount=money(fare-commission);
 const info=db.prepare(`INSERT INTO bookings(customer_name,phone,pickup,dropoff,trip_type,vehicle_type,travel_date,fare,commission,driver_amount)
 VALUES(?,?,?,?,?,?,?,?,?,?)`).run(clean(b.customerName),clean(b.phone),clean(b.pickup),clean(b.dropoff),clean(b.tripType),clean(b.vehicleType),clean(b.travelDate),fare,commission,driverAmount);
 const id=Number(info.lastInsertRowid);
 const note=`SP Travel booking ${id} commission`;
 const params=new URLSearchParams({pa:upiId,pn:'SP Travel',am:commission.toFixed(2),cu:'INR',tn:note});
 res.json({bookingId:id,commission,driverAmount,upiLink:`upi://pay?${params.toString()}`,message:'Booking request created. Pay the commission, then wait for admin verification.'});
});
app.post('/api/drivers',(req,res)=>{
 const d=req.body;
 if(['name','phone','vehicleNo','vehicleType'].some(k=>!clean(d[k]))) return res.status(400).json({error:'Complete all driver details.'});
 if(!/^[6-9]\d{9}$/.test(clean(d.phone))) return res.status(400).json({error:'Enter a valid mobile number.'});
 const info=db.prepare('INSERT INTO drivers(name,phone,vehicle_no,vehicle_type) VALUES(?,?,?,?)').run(clean(d.name),clean(d.phone),clean(d.vehicleNo),clean(d.vehicleType));
 res.json({driverId:Number(info.lastInsertRowid),message:'Driver application submitted for admin approval.'});
});
app.post('/api/admin/login',(req,res)=>{
 const phone=clean(req.body.phone), password=String(req.body.password||'');
 if(phone!==adminPhone || !bcrypt.compareSync(password,adminHash)) return res.status(401).json({error:'Invalid phone number or password.'});
 req.session.admin=true; res.json({ok:true});
});
app.post('/api/admin/logout',requireAdmin,(req,res)=>req.session.destroy(()=>res.json({ok:true})));
app.get('/api/admin/data',requireAdmin,(req,res)=>{
 const bookings=db.prepare(`SELECT b.*,d.name AS driver_name FROM bookings b LEFT JOIN drivers d ON b.driver_id=d.id ORDER BY b.id DESC`).all();
 const drivers=db.prepare('SELECT * FROM drivers ORDER BY id DESC').all();
 res.json({bookings,drivers});
});
app.post('/api/admin/bookings/:id/verify-payment',requireAdmin,(req,res)=>{
 const id=Number(req.params.id);
 const info=db.prepare("UPDATE bookings SET payment_status='verified', booking_status='approved' WHERE id=?").run(id);
 if(!info.changes)return res.status(404).json({error:'Booking not found.'});
 res.json({ok:true});
});
app.post('/api/admin/bookings/:id/assign',requireAdmin,(req,res)=>{
 const id=Number(req.params.id), driverId=Number(req.body.driverId);
 const driver=db.prepare("SELECT id FROM drivers WHERE id=? AND status='approved'").get(driverId);
 if(!driver)return res.status(400).json({error:'Choose an approved driver.'});
 const info=db.prepare("UPDATE bookings SET driver_id=?,booking_status='assigned' WHERE id=? AND payment_status='verified'").run(driverId,id);
 if(!info.changes)return res.status(400).json({error:'Verify commission payment before assigning a driver.'});
 res.json({ok:true});
});
app.post('/api/admin/drivers/:id/approve',requireAdmin,(req,res)=>{
 const info=db.prepare("UPDATE drivers SET status='approved' WHERE id=?").run(Number(req.params.id));
 if(!info.changes)return res.status(404).json({error:'Driver not found.'});
 res.json({ok:true});
});
app.post('/api/admin/bookings/:id/driver-collection',requireAdmin,(req,res)=>{
 const method=clean(req.body.method);
 if(!['cash','upi'].includes(method))return res.status(400).json({error:'Choose cash or UPI.'});
 const info=db.prepare("UPDATE bookings SET driver_collection=? WHERE id=?").run(method+'_collected',Number(req.params.id));
 if(!info.changes)return res.status(404).json({error:'Booking not found.'});
 res.json({ok:true});
});
app.get('/api/admin/upi-qr',requireAdmin,async(req,res)=>{
 const amount=Number(req.query.amount);
 if(!Number.isFinite(amount)||amount<=0)return res.status(400).json({error:'Invalid amount.'});
 const link=`upi://pay?${new URLSearchParams({pa:upiId,pn:'SP Travel',am:amount.toFixed(2),cu:'INR',tn:'SP Travel commission'})}`;
 res.json({qr:await QRCode.toDataURL(link),upiLink:link});
});
const port=Number(process.env.PORT||3000);
app.listen(port,()=>console.log(`SP Travel running on http://localhost:${port}`));
