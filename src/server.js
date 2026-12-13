require("dotenv").config();
const express=require("express");
const helmet=require("helmet");
const cors=require("cors");
const app=express();
const port=Number(process.env.PORT||3000);
const allowedOrigins=(process.env.CORS_ORIGINS||"").split(",").map(x=>x.trim()).filter(Boolean);
app.disable("x-powered-by");
app.use(helmet());
app.use(cors({origin(origin,callback){
  if(!origin||allowedOrigins.includes(origin))return callback(null,true);
  return callback(new Error("Origin is not allowed by CORS"));
}}));
app.use(express.json({limit:"1mb"}));
app.get("/api/v1/health",(_req,res)=>res.status(200).json({
  status:"ok",service:"iqdws-backend",apiVersion:"v1",timestamp:new Date().toISOString()
}));
app.use((error,_req,res,_next)=>{
  const status=error.status||500;
  res.status(status).json({error:{
    code:status===500?"INTERNAL_ERROR":"REQUEST_ERROR",
    message:status===500?"Internal server error":error.message
  }});
});
app.listen(port,()=>console.log(`IQDWS API listening on port ${port}`));
