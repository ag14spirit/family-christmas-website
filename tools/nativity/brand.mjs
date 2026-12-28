// What the printable downloads are stamped with. Override when building your own:
//   SITE_AUTHOR="The Smiths" SITE_LINK="example.com/nativity" npm run build
export const AUTHOR = process.env.SITE_AUTHOR || "Example Family";
export const LINK = process.env.SITE_LINK || "";
