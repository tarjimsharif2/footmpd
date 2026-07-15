const fs = require('fs');
let file = fs.readFileSync('src/components/ServerStreamPage.tsx', 'utf8');

const handleNextServer = `  const handleNextServer = () => {
    if (!match || !activeServer) return;
    const activeIndex = match.servers.findIndex((s: ServerLink) => s.id === activeServer.id);
    if (activeIndex >= 0 && activeIndex < match.servers.length - 1) {
      const nextServer = match.servers[activeIndex + 1];
      const nextServerSlug = serverSlugs[nextServer.id] || nextServer.id;
      if (window.location.pathname.includes('player.php')) {
        window.location.href = \`player.php?match=\${matchSlug}&server=\${nextServerSlug}\`;
      } else {
        window.location.href = \`/\${matchSlug}/\${nextServerSlug}\`;
      }
    }
  };`;

file = file.replace('  let initialUrl = activeServer ?', handleNextServer + '\n\n  let initialUrl = activeServer ?');

file = file.replace(
  '<ShakaPlayer \n               src={finalUrl} \n               title={activeServer.name}\n               headers={combinedHeaders}\n               drm={resolvedConfig?.drm ? resolvedConfig.drm : (activeServer.drm ? activeServer.drm : activeServer.drmKey)}\n            />',
  `<ShakaPlayer 
               src={finalUrl} 
               title={activeServer.name}
               headers={combinedHeaders}
               drm={resolvedConfig?.drm ? resolvedConfig.drm : (activeServer.drm ? activeServer.drm : activeServer.drmKey)}
               onErrorFallback={handleNextServer}
            />`
);

fs.writeFileSync('src/components/ServerStreamPage.tsx', file);
