const { PrismaClient } = require("@prisma/client");
const p = new PrismaClient();
p.user.findUnique({ where: { email: "profile-e2e-profiletest@darrow.test" } }).then(u => {
  console.log("DB name:", u.name);
  console.log("DB nameAr:", u.nameAr);
  console.log("DB avatar:", u.avatar);
  console.log("DB updatedAt:", u.updatedAt);
  return p.$disconnect();
}).catch(e => { console.error(e); p.$disconnect(); });
