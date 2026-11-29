          .addFields({ name: 'Status', value: `${accepted ? '✅ Geaccepteerd' : '❌ Afgewezen'} door <@${i.user.id}>` });
        await i.update({ embeds: [embed], components: [] });
        const user = await client.users.fetch(userId).catch(() => null);
        if (user) {
          await user.send(accepted
            ? '✅ Je bestelling bij TS SERVICES is **geaccepteerd**! We gaan ermee aan de slag.'
            : '❌ Je bestelling bij TS SERVICES is helaas **afgewezen**. Neem contact op voor meer info.'
          ).catch(() => {}); // DM's staan soms uit
        }
        return;
      }

      // /review
      if (i.isChatInputCommand() && i.commandName === 'review') {
        const stars = i.options.getInteger('sterren');
        const embed = new EmbedBuilder()
          .setTitle('Nieuwe review')
          .setDescription(`${'⭐'.repeat(stars)}\n\n**"${i.options.getString('tekst')}"**`)
          .setColor(0xffd700)
          .setFooter({ text: `Review van ${i.user.username}` })
          .setTimestamp();
        const ch = await client.channels.fetch(REVIEWS_CHANNEL);
        await ch.send({ embeds: [embed] });
        return i.reply({ content: '⭐ Bedankt voor je review!', ephemeral: true });
      }
    } catch (err) {
      console.error('orders.js fout:', err);
      if (!i.replied && !i.deferred) i.reply({ content: 'Er ging iets mis.', ephemeral: true }).catch(() => {});
    }
  });
};
