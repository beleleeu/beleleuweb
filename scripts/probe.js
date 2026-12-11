const {app}=require('electron');
const fs=require('fs');
fs.writeFileSync('C:/Users/Usuario/Documents/CLAUDE/beleleuweb/beleleuweb/scripts/probe.txt','hi '+process.versions.electron);
app.quit();
