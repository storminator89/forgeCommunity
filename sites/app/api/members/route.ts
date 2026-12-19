// app/api/members/route.ts

import { NextResponse } from "next/server";
import prisma from '@/lib/prisma';

export async function GET() {
  try {
    const members = await prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        image: true,
        title: true,
        bio: true,
        role: true,
        createdAt: true,
        _count: {
          select: { followers: true, posts: { where: { published: true } }, projects: true },
        },
        skills: {
          select: {
            skill: {
              select: { name: true },
            },
          },
        },
      },
    });

    const formattedMembers = members.map(member => ({
      id: member.id,
      name: member.name,
      image: member.image,
      title: member.title,
      bio: member.bio?.slice(0,320),
      posts: member._count.posts,
      projects: member._count.projects,
      role: member.role,
      createdAt: member.createdAt,
      followers: member._count.followers,
      skills: member.skills.map(({ skill }) => skill.name),
    }));

    return NextResponse.json(formattedMembers, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error("Fehler beim Abrufen der Mitglieder:", error);
    return NextResponse.json({ error: "Fehler beim Abrufen der Mitglieder" }, { status: 500 });
  }
}
