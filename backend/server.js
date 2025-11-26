const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const app = express();

app.use(bodyParser.json());
app.use(cors());

const users = [
  { username: "admin", password: "admin123", role: "admin" },
  { username: "user", password: "user123", role: "user" }
];

const totalGaraj = 8;
let bookings = [];

// ===== Helper =====
function formatDateDMY(date){
  const d = String(date.getDate()).padStart(2,'0');
  const m = String(date.getMonth()+1).padStart(2,'0');
  const y = date.getFullYear();
  return `${d}/${m}/${y}`;
}
function parseDMY(dateStr){
  const [d,m,y] = dateStr.split('/');
  return new Date(`${y}-${m}-${d}`);
}

// ===== LOGIN =====
app.post('/login', (req, res) => {
  const { username, password } = req.body;
  const user = users.find(u => u.username === username && u.password === password);
  if (!user) return res.json({ success: false, message: "Username atau password salah!" });
  res.json({ success: true, role: user.role, username: user.username });
});

// ===== CREATE BOOKING =====
app.post('/book', (req, res) => {
  const { username, studentName, studentID, startMonth, duration } = req.body;
  if (!username || !studentName || !studentID || !startMonth || !duration) {
    return res.json({ success: false, message: "Sila lengkapkan semua maklumat!" });
  }

  const [year,month] = startMonth.split('-');
  const startDate = new Date(`${year}-${month}-01`);
  const endDate = new Date(startDate);
  switch(parseInt(duration)){
    case 1: endDate.setMonth(endDate.getMonth()+1); break;
    case 3: endDate.setMonth(endDate.getMonth()+3); break;
    case 6: endDate.setMonth(endDate.getMonth()+6); break;
    case 12: endDate.setMonth(endDate.getMonth()+12); break;
  }

  bookings.push({
    id: Date.now(),
    username,
    studentName,
    studentID,
    startMonth: formatDateDMY(startDate),
    endMonth: formatDateDMY(endDate),
    duration: parseInt(duration),
    garaj: null,
    status: "Pending",
    message: ""
  });

  res.json({ success: true, message: "Tempahan berjaya dibuat!" });
});

// ===== GET BOOKINGS =====
app.get('/bookings',(req,res)=>{
  const { search, status } = req.query;
  let result = bookings;
  if(search){
    const s = search.toLowerCase();
    result = result.filter(b=>b.studentName.toLowerCase().includes(s) || b.studentID.toLowerCase().includes(s));
  }
  if(status) result = result.filter(b=>b.status===status);
  res.json(result);
});

// ===== GET USER HISTORY =====
app.get('/bookings/history/:username', (req,res)=>{
  const username = req.params.username;
  const userBookings = bookings.filter(b => b.username === username);
  res.json(userBookings);
});

// ===== DELETE =====
app.delete('/bookings/:id',(req,res)=>{
  const id = parseInt(req.params.id);
  bookings = bookings.filter(b=>b.id!==id);
  res.json({success:true,message:"Tempahan dipadam"});
});

// ===== EXTEND TEMPATAN =====
app.post('/bookings/:id/extend',(req,res)=>{
  const id=parseInt(req.params.id);
  const { extraMonths } = req.body;
  const booking = bookings.find(b=>b.id===id);
  if(!booking) return res.json({success:false,message:"Tempahan tidak dijumpai"});
  const [d,m,y] = booking.endMonth.split('/');
  let endDate = new Date(`${y}-${m}-01`);
  endDate.setMonth(endDate.getMonth()+parseInt(extraMonths));
  booking.endMonth = formatDateDMY(endDate);
  res.json({success:true,message:`Tempahan dilanjut sehingga ${booking.endMonth}`});
});

// ===== GARAGE FUNCTIONS =====
function getAvailableGarage(startMonth,endMonth){
  const startDate = parseDMY(startMonth);
  const endDate = parseDMY(endMonth);

  const occupiedGaraj = bookings
    .filter(b=>b.garaj!==null && b.status==="Approved")
    .filter(b=>{
      const bStart=parseDMY(b.startMonth);
      const bEnd=parseDMY(b.endMonth);
      return (startDate < bEnd && endDate > bStart);
    })
    .map(b=>b.garaj);

  const available=[];
  for(let i=1;i<=totalGaraj;i++){
    if(!occupiedGaraj.includes(i)) available.push(i);
  }
  return available;
}

function findNextAvailableMonth(startMonth, duration){
  let tempStart = parseDMY(startMonth);
  tempStart.setDate(1);
  const dur = parseInt(duration);

  while(true){
    const tempEnd = new Date(tempStart);
    tempEnd.setMonth(tempEnd.getMonth()+dur);
    const startStr = formatDateDMY(tempStart);
    const endStr = formatDateDMY(tempEnd);
    const avail = getAvailableGarage(startStr,endStr);
    if(avail.length>0) return startStr;
    tempStart.setMonth(tempStart.getMonth()+1);
  }
}

// ===== ASSIGN GARAGE =====
app.post('/bookings/:id/garaj',(req,res)=>{
  const id = parseInt(req.params.id);
  const { garaj } = req.body;
  const booking = bookings.find(b=>b.id===id);
  if(!booking) return res.json({success:false,message:"Tempahan tidak dijumpai"});

  const available = getAvailableGarage(booking.startMonth,booking.endMonth);
  if(available.length===0){
    booking.status="Rejected";
    const nextMonth = findNextAvailableMonth(booking.startMonth, booking.duration);
    booking.message = `Garaj penuh! Tempahan ditolak. Garaj kosong mula bulan: ${nextMonth}`;
    return res.json({success:false,message:booking.message});
  }

  if(!available.includes(parseInt(garaj))){
    booking.message="Garaj dipilih sudah penuh!";
    return res.json({success:false,message:booking.message});
  }

  booking.garaj = parseInt(garaj);
  booking.status="Approved";
  booking.message=`Garaj ${garaj} berjaya ditetapkan. Tempahan disahkan.`;
  res.json({success:true,message:booking.message});
});

// ===== GARAGE STATUS =====
app.get('/garaj-status',(req,res)=>{
  const status=[];
  for(let i=1;i<=totalGaraj;i++){
    const occupied = bookings.some(b=>b.garaj===i && b.status==="Approved");
    status.push({garaj:i,occupied});
  }
  res.json(status);
});

// ===== AUTO QUEUE STABLE =====
function checkQueue(){
  const pending = bookings.filter(b=>b.status==="Pending");
  pending.forEach(b=>{
    const available = getAvailableGarage(b.startMonth,b.endMonth);
    if(available.length>0){
      b.garaj = available[0];
      b.status = "Approved";
      b.message = `Garaj ${available[0]} berjaya ditetapkan dari queue`;
    } else {
      b.status="Rejected";
      const nextMonth = findNextAvailableMonth(b.startMonth, b.duration);
      b.message = `Garaj penuh! Tempahan ditolak. Garaj kosong mula bulan: ${nextMonth}`;
    }
  });
}
setInterval(checkQueue,30000);

// ===== EXPORT TO CSV =====
app.get('/export/csv',(req,res)=>{
  const headers = "Nama,No Matrik,Bulan Mula,Bulan Tamat,Tempoh,Garaj,Status,Mesej\n";
  const rows = bookings.map(b=>`${b.studentName},${b.studentID},${b.startMonth},${b.endMonth},${b.duration},${b.garaj||''},${b.status},${b.message}`).join("\n");
  const csv = headers+rows;
  res.setHeader('Content-disposition','attachment; filename=bookings.csv');
  res.set('Content-Type','text/csv');
  res.status(200).send(csv);
});

app.listen(3001,()=>console.log("Server berjalan di http://localhost:3001"));
